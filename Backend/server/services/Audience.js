// Who an offer is for ("audience"), shared by the welcome offer and coupons.
//
// Stored as JSON (WelcomeOffer.AudienceJson, PromoCodes.AudienceJson). Every rule that is set must
// match; an empty audience means every customer:
//   Mobiles       only these customers (10-digit numbers)
//   SignupFrom    signed up on or after this day (India date, YYYY-MM-DD)
//   SignupTo      signed up on or before this day
//   MinOrders     placed at least this many orders (cancelled and returned orders don't count)
//   MaxOrders     placed at most this many orders (0 = new customers only)
//   InactiveDays  no order in the last N days (win back customers who stopped ordering)
// e.g. { MinOrders: 1, MaxOrders: 1 } = customers who have ordered exactly once.
const pool = require('../utils/db');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const NOT_COUNTED = [3, 4, 6]; // cancelled by store, cancelled by customer, returned
const MAX_MOBILES = 5000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const wholeOrNull = (v) => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 ? n : NaN;
};

/**
 * Mobile numbers from a list or typed text (commas, semicolons or new lines between numbers; spaces
 * inside a number such as "+91 98765 43210" are fine). Returns { list, bad } (bad = first wrong entry).
 */
function mobileList(v) {
    let chunks = Array.isArray(v) ? v.map(String) : String(v || '').split(/[,;\n\r]+/);
    // "9876543210 9123456780" on one line: two numbers separated by a space.
    chunks = chunks.flatMap((c) => (c.replace(/\D/g, '').length > 12 ? c.trim().split(/\s+/) : [c]));
    const list = [];
    for (const c of chunks) {
        if (!c.trim()) continue;
        const digits = c.replace(/\D/g, '');
        const m = digits.length >= 10 ? digits.slice(-10) : '';
        if (!/^[6-9]\d{9}$/.test(m) || digits.length > 12) return { list, bad: c.trim() };
        if (!list.includes(m)) list.push(m);
    }
    return { list, bad: null };
}

function parse(raw) {
    if (!raw) return {};
    try {
        const a = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return a && typeof a === 'object' && !Array.isArray(a) ? a : {};
    } catch (e) {
        return {};
    }
}

/** Checks the admin's input. Returns { audience } (clean, only the rules that are set) or { error }. */
function normalize(input) {
    const a = parse(input);
    const out = {};
    const { list: clean, bad } = mobileList(a.Mobiles);
    if (bad) return { error: `${bad} is not a valid 10-digit mobile number.` };
    if (clean.length > MAX_MOBILES) return { error: `At most ${MAX_MOBILES} mobile numbers.` };
    if (clean.length) out.Mobiles = clean;

    for (const k of ['SignupFrom', 'SignupTo']) {
        const v = String(a[k] || '').trim().slice(0, 10);
        if (!v) continue;
        if (!DAY.test(v) || Number.isNaN(new Date(v + 'T00:00:00Z').getTime())) return { error: 'Enter valid sign-up dates.' };
        out[k] = v;
    }
    if (out.SignupFrom && out.SignupTo && out.SignupFrom > out.SignupTo) return { error: 'The sign-up "from" date must be before the "to" date.' };

    for (const k of ['MinOrders', 'MaxOrders', 'InactiveDays']) {
        const n = wholeOrNull(a[k]);
        if (Number.isNaN(n) || n > 100000) return { error: 'Order counts and days must be whole numbers.' };
        if (n !== null) out[k] = n;
    }
    if (out.MinOrders === 0) delete out.MinOrders; // "at least 0" is everyone
    if (out.InactiveDays === 0) delete out.InactiveDays;
    if (out.MinOrders != null && out.MaxOrders != null && out.MinOrders > out.MaxOrders) {
        return { error: 'Minimum orders must not be more than maximum orders.' };
    }
    return { audience: out };
}

const isEveryone = (a) => !a || Object.keys(parse(a)).length === 0;

const dayText = (d) => {
    const [y, m, dd] = d.split('-').map(Number);
    return `${dd} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
};

/** One line for the admin, e.g. "Signed up 1 Dec 2026 – 31 Dec 2026 · exactly 1 order". */
function describe(raw) {
    const a = parse(raw);
    if (isEveryone(a)) return 'All customers';
    const parts = [];
    if (a.Mobiles) parts.push(a.Mobiles.length === 1 ? `Only ${a.Mobiles[0]}` : `Only ${a.Mobiles.length} chosen customers`);
    if (a.SignupFrom && a.SignupTo) parts.push(`Signed up ${dayText(a.SignupFrom)} – ${dayText(a.SignupTo)}`);
    else if (a.SignupFrom) parts.push(`Signed up from ${dayText(a.SignupFrom)}`);
    else if (a.SignupTo) parts.push(`Signed up until ${dayText(a.SignupTo)}`);
    const min = a.MinOrders;
    const max = a.MaxOrders;
    const n = (k) => `${k} order${k === 1 ? '' : 's'}`;
    if (max === 0) parts.push('New customers (no orders yet)');
    else if (min != null && max != null && min === max) parts.push(`Exactly ${n(min)}`);
    else if (min != null && max != null) parts.push(`${min}–${max} orders`);
    else if (min != null) parts.push(`At least ${n(min)}`);
    else if (max != null) parts.push(`At most ${n(max)}`);
    if (a.InactiveDays) parts.push(`No order in the last ${a.InactiveDays} days`);
    return parts.join(' · ');
}

/** The facts the rules look at, for one customer. */
async function facts(userId) {
    if (!userId) return null;
    const [r] = await queryAsync(
        `SELECT RIGHT(u.MobileNumber, 10) AS Mobile,
                DATE_FORMAT(CONVERT_TZ(u.CreatedAt, '+00:00', '+05:30'), '%Y-%m-%d') AS SignupDay,
                (SELECT COUNT(*) FROM Orders o WHERE o.UserID = u.UserID AND o.OrderStatus NOT IN (${NOT_COUNTED.join(',')})) AS Orders,
                (SELECT TIMESTAMPDIFF(DAY, MAX(o.CreatedAt), UTC_TIMESTAMP()) FROM Orders o
                  WHERE o.UserID = u.UserID AND o.OrderStatus NOT IN (${NOT_COUNTED.join(',')})) AS DaysSinceOrder
           FROM Users u WHERE u.UserID = ? LIMIT 1`, [userId]);
    if (!r) return null;
    return {
        Mobile: r.Mobile || '',
        SignupDay: r.SignupDay || null,
        Orders: Number(r.Orders) || 0,
        DaysSinceOrder: r.DaysSinceOrder == null ? null : Number(r.DaysSinceOrder),
    };
}

/** True when the customer (their facts) is in the audience. */
function test(raw, f) {
    const a = parse(raw);
    if (isEveryone(a)) return true;
    if (!f) return false;
    if (a.Mobiles && !a.Mobiles.includes(f.Mobile)) return false;
    if (a.SignupFrom && (!f.SignupDay || f.SignupDay < a.SignupFrom)) return false;
    if (a.SignupTo && (!f.SignupDay || f.SignupDay > a.SignupTo)) return false;
    if (a.MinOrders != null && f.Orders < a.MinOrders) return false;
    if (a.MaxOrders != null && f.Orders > a.MaxOrders) return false;
    // Inactive: never ordered, or the last order is at least N days old.
    if (a.InactiveDays && f.DaysSinceOrder != null && f.DaysSinceOrder < a.InactiveDays) return false;
    return true;
}

/** Shortcut: is this customer in the audience? */
async function matches(raw, userId) {
    if (isEveryone(raw)) return true;
    return test(raw, await facts(userId));
}

module.exports = { mobileList, normalize, describe, facts, test, matches, isEveryone, parse, NOT_COUNTED };
