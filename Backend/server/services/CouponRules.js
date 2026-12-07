// Coupon rules beyond dates and minimum order: who it is for (services/Audience.js) and how many
// times it can be used (PromoCodes.MaxUsesPerUser, PromoCodes.MaxUsesTotal; NULL = no limit).
// An order uses a coupon when Orders.PromoCode holds it; cancelled and returned orders give it back.
const pool = require('../utils/db');
const Audience = require('./Audience');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});
const NOT_COUNTED = Audience.NOT_COUNTED.join(',');
const limit = (v) => (v === null || v === undefined || v === '' || !(Number(v) > 0) ? null : Number(v));

/** Uses of these codes, overall and by this customer: { CODE: { total, mine } }. */
async function usage(codes, userId) {
    const list = [...new Set(codes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean))];
    if (!list.length) return {};
    const rows = await queryAsync(
        `SELECT UPPER(PromoCode) AS Code, COUNT(*) AS Total, SUM(UserID = ?) AS Mine
           FROM Orders WHERE UPPER(PromoCode) IN (?) AND OrderStatus NOT IN (${NOT_COUNTED})
          GROUP BY UPPER(PromoCode)`, [userId || 0, list]).catch(() => []);
    const out = {};
    for (const r of rows) out[r.Code] = { total: Number(r.Total) || 0, mine: Number(r.Mine) || 0 };
    return out;
}

/**
 * Why this customer can't use this coupon (a message they may see), or null when they can.
 * facts and used can be passed in when checking many coupons for one customer.
 */
async function whyNot(promo, userId, facts, used) {
    const code = String(promo.PromoCode || '').toUpperCase();
    const perUser = limit(promo.MaxUsesPerUser);
    const total = limit(promo.MaxUsesTotal);
    if (perUser || total) {
        const u = (used || await usage([code], userId))[code] || { total: 0, mine: 0 };
        if (perUser && u.mine >= perUser) {
            return perUser === 1 ? `You have already used promo code ${code}` : `You have used promo code ${code} ${perUser} times already`;
        }
        if (total && u.total >= total) return `Promo code ${code} has been fully claimed`;
    }
    // After the limits, so a customer who used it is told so (using it may also move them out of
    // an audience such as "new customers").
    if (!Audience.isEveryone(promo.AudienceJson)) {
        const f = facts !== undefined ? facts : await Audience.facts(userId);
        if (!Audience.test(promo.AudienceJson, f)) return `Promo code ${code} isn't available on your account`;
    }
    return null;
}

/** Only the coupons this customer can use (for lists and suggestions). */
async function forUser(promos, userId) {
    const list = promos || [];
    if (!list.length) return [];
    const needsFacts = list.some((p) => !Audience.isEveryone(p.AudienceJson));
    const facts = needsFacts ? await Audience.facts(userId) : null;
    const used = list.some((p) => limit(p.MaxUsesPerUser) || limit(p.MaxUsesTotal))
        ? await usage(list.map((p) => p.PromoCode), userId) : {};
    const out = [];
    for (const p of list) {
        if (!(await whyNot(p, userId, facts, used))) out.push(p);
    }
    return out;
}

/** Validates the admin's audience and limits. Returns { values } for the PromoCodes row, or { error }. */
function fromAdmin(body) {
    const values = {};
    if (body.Audience !== undefined || body.AudienceJson !== undefined) {
        const n = Audience.normalize(body.Audience !== undefined ? body.Audience : body.AudienceJson);
        if (n.error) return { error: n.error };
        values.AudienceJson = Audience.isEveryone(n.audience) ? null : JSON.stringify(n.audience);
    }
    for (const k of ['MaxUsesPerUser', 'MaxUsesTotal']) {
        if (body[k] === undefined) continue;
        const raw = body[k];
        if (raw === null || String(raw).trim() === '' || Number(raw) === 0) { values[k] = null; continue; }
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 0 || n > 10000000) return { error: 'Use limits must be whole numbers (empty = no limit).' };
        values[k] = n;
    }
    return { values };
}

module.exports = { whyNot, forUser, usage, fromAdmin };
