// Store-wide customer notice (high demand, heavy rain, ...) and scheduled-delivery slots.
// Both are set by the admin in Settings > Operational and live on the AdminShopToggleSettings row.
const moment = require('moment');
const pool = require('../utils/db');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const NOTICE_TYPES = ['info', 'high_demand', 'rain', 'other'];
const IST = 330; // minutes

// Same slots the 1.2.5 app has built in (2-hour slots 8 AM - 10 PM, 1 hour lead, up to 30 days ahead),
// so older apps keep working until the admin changes them.
const SLOT_DEFAULTS = { enabled: true, startHour: 8, endHour: 22, intervalMinutes: 120, leadMinutes: 60, maxDays: 30, maxOrders: null };

async function shopRow() {
    const [row] = await queryAsync('SELECT * FROM AdminShopToggleSettings LIMIT 1').catch(() => []);
    return row || {};
}

const int = (v, dflt) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : dflt; };

/** The notice customers should see now, or null. */
function activeNotice(shop, now = moment()) {
    if (!shop || Number(shop.StoreNoticeEnabled) !== 1) return null;
    const text = String(shop.StoreNoticeText || '').trim();
    if (!text) return null;
    if (shop.StoreNoticeUntil && moment(shop.StoreNoticeUntil).isValid() && moment(shop.StoreNoticeUntil).isBefore(now)) return null;
    const type = NOTICE_TYPES.includes(shop.StoreNoticeType) ? shop.StoreNoticeType : 'info';
    return {
        Type: type,
        Text: text,
        Until: shop.StoreNoticeUntil ? moment(shop.StoreNoticeUntil).toISOString() : null,
        ExtraMinutes: Math.max(0, int(shop.NoticeExtraETAMinutes, 0)),
    };
}

// Uses its own Slot* columns. The older SchedulingEnabled / MaximumScheduleDays / MinimumScheduleHours /
// DeliverySlotInterval columns were never used and hold values (scheduling off, 30-minute slots) that
// would change what the live app offers, so they are left alone.
function slotConfig(shop) {
    const s = shop || {};
    const cfg = {
        enabled: s.SlotsEnabled === undefined || s.SlotsEnabled === null ? SLOT_DEFAULTS.enabled : Number(s.SlotsEnabled) === 1,
        startHour: int(s.SlotStartHour, SLOT_DEFAULTS.startHour),
        endHour: int(s.SlotEndHour, SLOT_DEFAULTS.endHour),
        intervalMinutes: int(s.SlotIntervalMinutes, SLOT_DEFAULTS.intervalMinutes),
        leadMinutes: Math.max(0, int(s.SlotLeadMinutes, SLOT_DEFAULTS.leadMinutes)),
        maxDays: int(s.SlotMaxDays, SLOT_DEFAULTS.maxDays),
        maxOrders: s.SlotMaxOrders === undefined || s.SlotMaxOrders === null || s.SlotMaxOrders === '' ? null : Math.max(0, int(s.SlotMaxOrders, 0)) || null,
    };
    if (!(cfg.intervalMinutes >= 30 && cfg.intervalMinutes <= 720)) cfg.intervalMinutes = SLOT_DEFAULTS.intervalMinutes;
    if (!(cfg.startHour >= 0 && cfg.startHour < 24)) cfg.startHour = SLOT_DEFAULTS.startHour;
    if (!(cfg.endHour > cfg.startHour && cfg.endHour <= 24)) cfg.endHour = SLOT_DEFAULTS.endHour;
    if (!(cfg.maxDays >= 0 && cfg.maxDays <= 60)) cfg.maxDays = SLOT_DEFAULTS.maxDays;
    return cfg;
}

/** Slot start minutes-after-midnight (India time) for one day. */
function dayStarts(cfg) {
    const out = [];
    for (let m = cfg.startHour * 60; m + cfg.intervalMinutes <= cfg.endHour * 60; m += cfg.intervalMinutes) out.push(m);
    return out;
}

const label = (start) => start.clone().utcOffset(IST).format('h:mm A').replace(':00', '');

/** Orders already booked per slot start (UTC 'YYYY-MM-DD HH:mm:ss'), excluding cancelled ones. */
async function bookedCounts(fromUtc, toUtc) {
    const rows = await queryAsync(
        `SELECT DATE_FORMAT(ScheduledDateTime, '%Y-%m-%d %H:%i:%s') AS Slot, COUNT(*) AS N FROM Orders
          WHERE ScheduleStatus = 'Scheduled' AND ScheduledDateTime >= ? AND ScheduledDateTime < ?
            AND OrderStatus NOT IN (3, 4, 6) GROUP BY Slot`, [fromUtc, toUtc]).catch(() => []);
    const map = {};
    rows.forEach((r) => { map[r.Slot] = Number(r.N) || 0; });
    return map;
}

/** Slots on offer now: [{ Date, DayLabel, Slots: [{ Start (UTC), Label, Full }] }]. */
async function availableSlots(now = moment()) {
    const shop = await shopRow();
    const cfg = slotConfig(shop);
    if (!cfg.enabled) return { Enabled: false, Config: cfg, Days: [] };
    const earliest = now.clone().add(cfg.leadMinutes, 'minutes');
    const todayIst = now.clone().utcOffset(IST).startOf('day');
    const lastDay = todayIst.clone().add(cfg.maxDays, 'days');
    const counts = cfg.maxOrders ? await bookedCounts(todayIst.clone().utc().format('YYYY-MM-DD HH:mm:ss'), lastDay.clone().add(1, 'day').utc().format('YYYY-MM-DD HH:mm:ss')) : {};
    // No slots while the store is closed for a planned closure (holiday, days off).
    const closures = await require('./StoreHours').closuresBetween(todayIst.toDate(), lastDay.clone().add(1, 'day').toDate());
    const inClosure = (m) => closures.some((c) => m.toDate() >= c.StartAt && m.toDate() < c.EndAt);
    const days = [];
    for (let d = 0; d <= cfg.maxDays; d++) {
        const day = todayIst.clone().add(d, 'days');
        const slots = dayStarts(cfg).map((m) => {
            const start = day.clone().add(m, 'minutes');
            const end = start.clone().add(cfg.intervalMinutes, 'minutes');
            const key = start.clone().utc().format('YYYY-MM-DD HH:mm:ss');
            return {
                Start: key,
                Label: `${label(start)} - ${label(end)}`,
                Full: cfg.maxOrders ? (counts[key] || 0) >= cfg.maxOrders : false,
                _start: start,
            };
        }).filter((s) => s._start.isAfter(earliest) && !inClosure(s._start)).map(({ _start, ...s }) => s);
        if (slots.length) {
            days.push({
                Date: day.format('YYYY-MM-DD'),
                DayLabel: d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : day.format('ddd, MMM D'),
                Slots: slots,
            });
        }
    }
    return { Enabled: true, Config: cfg, Days: days };
}

/**
 * Checks a scheduled time sent by the app (UTC 'YYYY-MM-DD HH:mm:ss').
 * @returns {Promise<string|null>} a message for the customer, or null when the slot is fine
 */
async function checkScheduledTime(value, now = moment()) {
    const shop = await shopRow();
    const cfg = slotConfig(shop);
    if (!cfg.enabled) return 'Scheduled delivery is not available right now. Please choose "Deliver now".';
    const start = moment.utc(String(value || '').replace('T', ' ').replace(/Z$/, ''), ['YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DD HH:mm'], true);
    if (!start.isValid()) return 'Please choose a delivery slot again.';
    if (!start.isAfter(now.clone().add(cfg.leadMinutes, 'minutes'))) return 'That delivery slot is no longer available. Please choose a later slot.';
    const ist = start.clone().utcOffset(IST);
    const dayDiff = ist.clone().startOf('day').diff(now.clone().utcOffset(IST).startOf('day'), 'days');
    if (dayDiff > cfg.maxDays) return `Deliveries can be scheduled up to ${cfg.maxDays} days ahead.`;
    const minutes = ist.hours() * 60 + ist.minutes();
    if (ist.seconds() !== 0 || !dayStarts(cfg).includes(minutes)) return 'Please choose one of the delivery slots shown.';
    const closed = await require('./StoreHours').closuresBetween(start.toDate(), start.clone().add(1, 'second').toDate());
    if (closed.length) return 'The store is closed at that time. Please choose another slot.';
    if (cfg.maxOrders) {
        const key = start.format('YYYY-MM-DD HH:mm:ss');
        const counts = await bookedCounts(key, start.clone().add(1, 'second').format('YYYY-MM-DD HH:mm:ss'));
        if ((counts[key] || 0) >= cfg.maxOrders) return 'That delivery slot is full. Please choose another slot.';
    }
    return null;
}

module.exports = { shopRow, activeNotice, slotConfig, availableSlots, checkScheduledTime, NOTICE_TYPES, SLOT_DEFAULTS };
