// Scheduled push notifications set by the admin: once at a date and time, every day, or on chosen
// week days at a time (e.g. Mon 9:00 "Fresh vegetables", Fri 18:00 "Weekend offers"). Times are India
// time. Each send goes to the customers in the schedule's audience (services/Audience.js) and into
// their in-app notification list, the same as a manual broadcast.
//
// A check runs every minute. A send is claimed in the database first (LastSentKey), so it never goes
// out twice, even with two backends running. A send missed by more than 30 minutes (server down) is
// skipped rather than sent late.
const pool = require('../utils/db');
const Audience = require('./Audience');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const LATE_LIMIT_MIN = 30;
const TYPES = ['once', 'daily', 'weekly'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ACTIVE = 1;
const PAUSED = 0;
const DONE = 2;
const DELETED = 9;

const pad = (n) => String(n).padStart(2, '0');

/** India time parts for a moment (default now). */
function istParts(at = new Date()) {
    const d = new Date(at.getTime() + 330 * 60000);
    return {
        date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
        minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
        weekday: d.getUTCDay(),
    };
}

const toMinutes = (hhmm) => {
    const m = String(hhmm || '').match(/^(\d{2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const days = (s) => String(s == null ? '' : s).split(',').map((x) => x.trim()).filter((x) => /^[0-6]$/.test(x)).map(Number);
const dateText = (d) => (d instanceof Date ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : String(d || '').slice(0, 10));

/**
 * The send this schedule owes right now (a key such as "2026-12-08 09:00"), or null.
 * Pure: takes the schedule row and the India-time parts.
 */
function dueKey(s, now) {
    if (Number(s.Status) !== ACTIVE) return null;
    const at = toMinutes(s.SendTime);
    if (at == null) return null;
    const late = now.minutes - at;
    if (late < 0 || late > LATE_LIMIT_MIN) return null;
    const type = s.RepeatType;
    if (type === 'once') {
        if (dateText(s.SendDate) !== now.date) return null;
    } else {
        if (s.StartDate && now.date < dateText(s.StartDate)) return null;
        if (s.EndDate && now.date > dateText(s.EndDate)) return null;
        if (type === 'weekly' && !days(s.Days).includes(now.weekday)) return null;
        if (type !== 'weekly' && type !== 'daily') return null;
    }
    const key = `${now.date} ${s.SendTime}`;
    return s.LastSentKey === key ? null : key;
}

/** Plain words: "Every Mon, Wed at 09:00", "Once on 2026-12-24 at 18:00". */
function describeWhen(s) {
    const t = s.SendTime;
    if (s.RepeatType === 'once') return `Once on ${dateText(s.SendDate)} at ${t}`;
    const range = [s.StartDate ? `from ${dateText(s.StartDate)}` : '', s.EndDate ? `until ${dateText(s.EndDate)}` : ''].filter(Boolean).join(' ');
    if (s.RepeatType === 'daily') return `Every day at ${t}${range ? ' ' + range : ''}`;
    const list = days(s.Days);
    const which = list.length === 7 ? 'day' : list.sort().map((d) => DAY_NAMES[d]).join(', ');
    return `Every ${which} at ${t}${range ? ' ' + range : ''}`;
}

/** Next send time from now (India time), e.g. "2026-12-08 09:00", or null. Looks 8 days ahead. */
function nextSend(s, from = new Date()) {
    if (Number(s.Status) !== ACTIVE) return null;
    const at = toMinutes(s.SendTime);
    if (at == null) return null;
    const start = istParts(from);
    for (let i = 0; i <= 8; i += 1) {
        const p = istParts(new Date(from.getTime() + i * 86400000));
        if (i === 0 && at < start.minutes) continue;
        const probe = { ...p, minutes: at };
        const key = dueKey({ ...s, LastSentKey: null }, probe);
        if (key && key !== s.LastSentKey) return key;
        if (s.RepeatType === 'once' && p.date > dateText(s.SendDate)) return null;
    }
    return null;
}

/** Validates the admin's input. Returns { values } for the table, or { error }. */
function fromAdmin(body, media, req) {
    const title = String(body.Title || '').trim();
    const message = String(body.Message || '').trim();
    if (!title) return { error: 'Enter a title.' };
    if (title.length > 65) return { error: 'Title can be at most 65 characters.' };
    if (!message) return { error: 'Enter a message.' };
    if (message.length > 500) return { error: 'Message can be at most 500 characters.' };
    const type = TYPES.includes(body.RepeatType) ? body.RepeatType : null;
    if (!type) return { error: 'Choose once, every day or chosen week days.' };
    if (toMinutes(body.SendTime) == null || toMinutes(body.SendTime) >= 24 * 60) return { error: 'Enter a time such as 09:00.' };
    const values = {
        Title: title,
        Message: message,
        RepeatType: type,
        SendTime: body.SendTime,
        SendDate: null,
        Days: null,
        StartDate: body.StartDate ? String(body.StartDate).slice(0, 10) : null,
        EndDate: body.EndDate ? String(body.EndDate).slice(0, 10) : null,
    };
    if (type === 'once') {
        const d = String(body.SendDate || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: 'Choose the date to send.' };
        const now = istParts();
        if (d < now.date || (d === now.date && toMinutes(body.SendTime) < now.minutes)) return { error: 'That date and time has already passed.' };
        values.SendDate = d;
        values.StartDate = null;
        values.EndDate = null;
    }
    if (type === 'weekly') {
        const list = [...new Set(days(Array.isArray(body.Days) ? body.Days.join(',') : body.Days))];
        if (!list.length) return { error: 'Choose at least one week day.' };
        values.Days = list.sort().join(',');
    }
    if (values.StartDate && values.EndDate && values.StartDate > values.EndDate) return { error: 'The start date must be before the end date.' };

    const rawImage = String(body.ImageUrl || '').trim();
    if (rawImage && !/^https?:\/\/\S+\.(png|jpe?g|webp|gif)(\?\S*)?$/i.test(rawImage)) {
        return { error: 'The picture must be a PNG, JPG, WebP or GIF image link.' };
    }
    values.ImageUrl = rawImage ? media.toStoredUrl(rawImage).slice(0, 500) : null;
    // The full public address is worked out now (the minute check has no web request to go by).
    values.PushImageUrl = values.ImageUrl ? media.publicUrl(values.ImageUrl, req).slice(0, 600) : null;

    if (body.Audience !== undefined) {
        const a = Audience.normalize(body.Audience || {});
        if (a.error) return { error: a.error };
        values.AudienceJson = Audience.isEveryone(a.audience) ? null : JSON.stringify(a.audience);
    }
    return { values };
}

/** Customers to send to: those with a push token, in the audience. */
async function recipients(audienceJson) {
    const rows = await queryAsync(
        `SELECT u.UserID, RIGHT(u.MobileNumber, 10) AS Mobile,
                DATE_FORMAT(CONVERT_TZ(u.CreatedAt, '+00:00', '+05:30'), '%Y-%m-%d') AS SignupDay,
                COUNT(o.OrderID) AS Orders,
                TIMESTAMPDIFF(DAY, MAX(o.CreatedAt), UTC_TIMESTAMP()) AS DaysSinceOrder
           FROM Users u
           LEFT JOIN Orders o ON o.UserID = u.UserID AND o.OrderStatus NOT IN (${Audience.NOT_COUNTED.join(',')})
          WHERE u.FCMToken IS NOT NULL AND u.FCMToken NOT IN ('', 'NA') AND u.Status = 1
          GROUP BY u.UserID`);
    return rows.filter((r) => Audience.test(audienceJson, {
        Mobile: r.Mobile || '',
        SignupDay: r.SignupDay,
        Orders: Number(r.Orders) || 0,
        DaysSinceOrder: r.DaysSinceOrder == null ? null : Number(r.DaysSinceOrder),
    })).map((r) => r.UserID);
}

async function send(s, userIds) {
    const CommonController = require('../controllers/CommonController');
    const body = { Title: s.Title, Message: s.Message, ImageUrl: s.ImageUrl || null, PushImageUrl: s.PushImageUrl || null };
    let sent = 0;
    for (const id of userIds) {
        try {
            await CommonController.Send_Notification(body, id, 'admin');
            sent += 1;
        } catch (e) {
            // one customer's failure never stops the rest
        }
    }
    return sent;
}

/** One minute's check: sends what is due. Returns [{ ID, key, sent }]. */
async function tick(at = new Date()) {
    const now = istParts(at);
    const rows = await queryAsync(`SELECT * FROM ScheduledNotifications WHERE Status = ${ACTIVE}`);
    const done = [];
    for (const s of rows) {
        const key = dueKey(s, now);
        if (!key) continue;
        // Claim it: only one caller can move LastSentKey to this key.
        const claim = await queryAsync(
            `UPDATE ScheduledNotifications SET LastSentKey = ?, LastSentAt = UTC_TIMESTAMP()
              WHERE ID = ? AND Status = ${ACTIVE} AND (LastSentKey IS NULL OR LastSentKey <> ?)`, [key, s.ID, key]);
        if (!claim.affectedRows) continue;
        const ids = await recipients(s.AudienceJson);
        const sent = await send(s, ids);
        await queryAsync(
            `UPDATE ScheduledNotifications SET LastSentCount = ?, TotalSent = TotalSent + ?,
                    Status = IF(RepeatType = 'once', ${DONE}, Status) WHERE ID = ?`, [sent, sent, s.ID]);
        console.warn(`[scheduled-push] #${s.ID} "${s.Title}" ${key}: sent to ${sent} customer(s)`);
        done.push({ ID: s.ID, key, sent });
    }
    return done;
}

let timer = null;
function start() {
    if (timer || process.env.DISABLE_SCHEDULED_PUSHES === 'true') return;
    const run = () => tick().catch((e) => console.warn(`[scheduled-push] check failed: ${e.message}`));
    timer = setInterval(run, 60 * 1000);
    timer.unref();
}

module.exports = {
    istParts, dateText, dueKey, describeWhen, nextSend, fromAdmin, recipients, send, tick, start,
    ACTIVE, PAUSED, DONE, DELETED, DAY_NAMES,
};
