// Whether the store takes orders right now.
//
// The weekly timings (OrderTimings, IST) are the schedule. The admin can
// override it from the Store Timings page:
//   AUTO   - follow the timings (default)
//   OPEN   - open now, whatever the timings say
//   CLOSED - closed now, whatever the timings say
// An override can carry StoreModeUntil (UTC); once that passes the store is
// back on the timings. Nothing needs to run at that moment: it is checked on
// every read.
//
// Planned closures (StoreClosures, UTC StartAt/EndAt, e.g. a holiday or a few
// days off) close the store while they last, unless the admin has switched it
// to "Open now". Order: manual Open/Close now > planned closure > timings.
const pool = require('../utils/db');

const IST_OFFSET_MIN = 330;
const DAY_MIN = 24 * 60;
const MODES = ['AUTO', 'OPEN', 'CLOSED'];

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

// Accepts "HH:MM:SS" and "HH:MM" (the admin timings page saves the latter).
const toMinutes = (time) => {
    const [h = 0, m = 0, s = 0] = String(time).split(':').map((x) => parseInt(x, 10) || 0);
    return h * 60 + m + s / 60;
};

// Minutes since IST midnight for a Date.
const istMinutes = (date) => {
    const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
    return (utcMin + IST_OFFSET_MIN) % DAY_MIN;
};

// A slot whose end is before its start runs past midnight (22:00-02:00).
const inSlot = (min, slot) => (slot.start <= slot.end
    ? min >= slot.start && min <= slot.end
    : min >= slot.start || min <= slot.end);

const openBySchedule = (slots, min) => slots.some((slot) => inSlot(min, slot));

// The next moment the schedule flips between open and closed, or null when it never does.
const nextScheduleChange = (slots, now) => {
    if (!slots.length) return null;
    const min = istMinutes(now);
    const current = openBySchedule(slots, min);
    const deltas = [...new Set(slots.flatMap((s) => [s.start, s.end + 1 / 60]))]
        .map((b) => ((b - min) % DAY_MIN + DAY_MIN) % DAY_MIN)
        .filter((d) => d > 0)
        .sort((a, b) => a - b);
    for (const d of deltas) {
        if (openBySchedule(slots, (min + d) % DAY_MIN) !== current) {
            return new Date(now.getTime() + Math.round(d * 60) * 1000);
        }
    }
    return null;
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "8:00 AM", "tomorrow 8:00 AM", or "Wed 3 Dec 8:00 AM" further ahead (IST).
const formatIst = (date, now) => {
    if (!date) return null;
    const ist = new Date(date.getTime() + IST_OFFSET_MIN * 60000);
    const istNow = new Date(now.getTime() + IST_OFFSET_MIN * 60000);
    let h = ist.getUTCHours();
    const m = String(ist.getUTCMinutes()).padStart(2, '0');
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const dayNo = (d) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000);
    const diff = dayNo(ist) - dayNo(istNow);
    const day = diff === 0 ? '' : diff === 1 ? 'tomorrow '
        : `${DAYS[ist.getUTCDay()]} ${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} `;
    return `${day}${h}:${m} ${ampm}`;
};

// "at 8:00 AM" / "tomorrow at 8:00 AM" / "on Wed 3 Dec at 8:00 AM", for "Opens ..." sentences.
const atPhrase = (label) => {
    if (!label) return null;
    if (label.startsWith('tomorrow ')) return `tomorrow at ${label.slice(9)}`;
    const m = label.match(/^(\w{3} \d{1,2} \w{3}) (.+)$/);
    return m ? `on ${m[1]} at ${m[2]}` : `at ${label}`;
};

const sqlUtc = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
// Stored DATETIMEs are UTC; read them as UTC whatever the server's time zone is.
const asUtc = (v) => (v instanceof Date ? v : new Date(String(v).replace(' ', 'T') + 'Z'));

/** Active planned closures overlapping [from, to) (Dates). */
async function closuresBetween(from, to) {
    const rows = await query(
        `SELECT ClosureID, StartAt, EndAt, Reason FROM StoreClosures
          WHERE Status = 1 AND StartAt < ? AND EndAt > ? ORDER BY StartAt`,
        [sqlUtc(to), sqlUtc(from)]).catch(() => []);
    return rows.map((r) => ({ ...r, StartAt: asUtc(r.StartAt), EndAt: asUtc(r.EndAt) }));
}

async function getState(now = new Date()) {
    const [settings] = await query('SELECT SettingID, ShopStatus, StoreMode, StoreModeUntil FROM AdminShopToggleSettings LIMIT 1');
    const timings = await query('SELECT TimingID, StartTime, EndTime FROM OrderTimings WHERE Status = 1 ORDER BY StartTime');
    const slots = timings.map((t) => ({ start: toMinutes(t.StartTime), end: toMinutes(t.EndTime) }));

    let mode = MODES.includes(settings && settings.StoreMode) ? settings.StoreMode : 'AUTO';
    let until = settings && settings.StoreModeUntil ? new Date(settings.StoreModeUntil) : null;
    if (mode !== 'AUTO' && until && until <= now) {
        mode = 'AUTO';
        until = null;
    }

    const scheduleOpen = openBySchedule(slots, istMinutes(now));
    // Planned closures: the one happening now, and the next ones (for the admin page).
    const upcoming = await closuresBetween(now, new Date(now.getTime() + 400 * 86400000));
    const closure = upcoming.find((c) => c.StartAt <= now) || null;
    const isOpen = mode === 'OPEN' ? true : mode === 'CLOSED' ? false : (closure ? false : scheduleOpen);

    // When the open/closed state will next change, as far as we know.
    let changeAt;
    if (mode === 'AUTO' && closure) {
        // Reopens when the closure ends, if the timings say open then; otherwise at the next opening.
        changeAt = openBySchedule(slots, istMinutes(closure.EndAt)) ? closure.EndAt : nextScheduleChange(slots, closure.EndAt);
    } else if (mode === 'AUTO') {
        changeAt = nextScheduleChange(slots, now);
        // An open store closes early when a planned closure starts first.
        const next = upcoming.find((c) => c.StartAt > now);
        if (isOpen && next && (!changeAt || next.StartAt < changeAt)) changeAt = next.StartAt;
    } else if (until) {
        const backOnSchedule = openBySchedule(slots, istMinutes(until));
        changeAt = backOnSchedule === isOpen ? nextScheduleChange(slots, until) : until;
    } else {
        changeAt = null;
    }

    return {
        isOpen,
        mode,
        modeUntil: until,
        scheduleOpen,
        hasTimings: slots.length > 0,
        changeAt,
        changeAtLabel: formatIst(changeAt, now),
        changeAtPhrase: atPhrase(formatIst(changeAt, now)),
        closure: closure && mode === 'AUTO' ? { ClosureID: closure.ClosureID, Reason: closure.Reason, StartAt: closure.StartAt, EndAt: closure.EndAt } : null,
        closures: upcoming.map((c) => ({ ClosureID: c.ClosureID, Reason: c.Reason, StartAt: c.StartAt, EndAt: c.EndAt, Now: c.StartAt <= now })),
        timings,
        settingId: settings ? settings.SettingID : 1,
    };
}

// Customer-facing wording, shared by the app banner and order placement.
const customerMessage = (state) => {
    if (state.isOpen) return "We're available now";
    const reason = state.closure && state.closure.Reason ? String(state.closure.Reason).trim() : '';
    return reason ? `We're closed now · ${reason}` : "We're closed now";
};

const opensAtText = (state) => (state.isOpen || !state.changeAtPhrase ? null : `We open ${state.changeAtPhrase}`);

// mode: AUTO | OPEN | CLOSED. untilNextChange: switch back to the timings at
// the next scheduled opening/closing instead of staying until changed.
// untilAt (Date): back to the timings at that moment ("close for 5 hours", "for 2 days").
async function setMode(mode, untilNextChange, now = new Date(), untilAt = null) {
    if (!MODES.includes(mode)) throw new Error('Mode must be AUTO, OPEN or CLOSED');
    let until = null;
    if (mode !== 'AUTO' && untilAt instanceof Date && untilAt > now) {
        until = untilAt;
    } else if (mode !== 'AUTO' && untilNextChange) {
        const timings = await query('SELECT StartTime, EndTime FROM OrderTimings WHERE Status = 1');
        until = nextScheduleChange(timings.map((t) => ({ start: toMinutes(t.StartTime), end: toMinutes(t.EndTime) })), now);
    }
    await query('UPDATE AdminShopToggleSettings SET StoreMode = ?, StoreModeUntil = ?, ShopStatus = ?',
        [mode, until, mode === 'CLOSED' ? 0 : 1]);
    return getState(now);
}

// ---- planned closures (admin > Store Timings)
const MAX_CLOSURE_DAYS = 60;

/** Adds a closure. start/end are Dates. Returns { error } or { ClosureID }. */
async function addClosure({ start, end, reason, adminId }, now = new Date()) {
    if (!(start instanceof Date) || isNaN(start) || !(end instanceof Date) || isNaN(end)) return { error: 'Choose when the closure starts and ends' };
    if (end <= start) return { error: 'The closure must end after it starts' };
    if (end <= now) return { error: 'That time has already passed' };
    if (end - start > MAX_CLOSURE_DAYS * 86400000) return { error: `A closure can be at most ${MAX_CLOSURE_DAYS} days` };
    const text = String(reason || '').trim().slice(0, 120) || null;
    const r = await query('INSERT INTO StoreClosures (StartAt, EndAt, Reason, Status, CreatedBy) VALUES (?, ?, ?, 1, ?)',
        [sqlUtc(start), sqlUtc(end), text, adminId || null]);
    return { ClosureID: r.insertId };
}

async function cancelClosure(id) {
    const r = await query('UPDATE StoreClosures SET Status = 0 WHERE ClosureID = ? AND Status = 1', [id]);
    return r.affectedRows > 0;
}

module.exports = { getState, setMode, customerMessage, opensAtText, nextScheduleChange, openBySchedule, MODES,
    closuresBetween, addClosure, cancelClosure, formatIst, MAX_CLOSURE_DAYS };
