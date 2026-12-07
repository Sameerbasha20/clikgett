// Welcome offer: ₹ cashback (ClikGett Cash) on each of a new customer's first N orders
// (e.g. ₹100 on the 1st, ₹50 on the 2nd, ₹100 on the 3rd), when the items total reaches a minimum.
// The customer pays the full bill; the cashback is credited to their wallet when that order is
// delivered (Orders.WelcomeCashback, paid once: WelcomeCashbackPaidAt). Until Dec 2026 it was an
// instant discount (Orders.WelcomeDiscount); old orders keep that.
// Cancelled and returned orders don't count, so the step is offered again.
//
// Who gets it is set by the admin (WelcomeOffer.AudienceJson, services/Audience.js): all customers,
// chosen mobile numbers, a sign-up date range, an order count (e.g. exactly one order), inactive days.
//
// One or the other: a customer who joined with a referral code (and refer & earn is on) gets the
// referral reward, not the welcome offer.
const pool = require('../utils/db');
const Audience = require('./Audience');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const money = (n) => Math.round((parseFloat(n) || 0) * 100) / 100;
const WELCOME_CASHBACK = 9; // Wallets.ContentType for welcome cashback
const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 100 >> 3 ^ 1 && n % 10] || 'th'}`;
const MAX_STEPS = 10;
const NOT_COUNTED = [3, 4, 6]; // cancelled by store, cancelled by customer, returned

function parseSteps(raw) {
    try {
        const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return (Array.isArray(list) ? list : []).map(money).filter((n) => n > 0).slice(0, MAX_STEPS);
    } catch (e) {
        return [];
    }
}

async function config() {
    const rows = await queryAsync('SELECT * FROM WelcomeOffer WHERE ID = 1').catch(() => []);
    const r = rows[0] || {};
    return {
        Enabled: Number(r.Enabled) === 1,
        Title: r.Title || 'Welcome offer for you!',
        MinOrderValue: money(r.MinOrderValue != null ? r.MinOrderValue : 299),
        Steps: parseSteps(r.StepsJson || '[]'),
        Audience: Audience.parse(r.AudienceJson),
        AudienceText: Audience.describe(r.AudienceJson),
    };
}

/** Validates and saves the admin's settings. Returns an error message or null. */
async function save(body) {
    const steps = Array.isArray(body.Steps) ? body.Steps.map((n) => parseFloat(n)) : null;
    if (!steps || !steps.length) return 'Add at least one order with a cashback.';
    if (steps.length > MAX_STEPS) return `At most ${MAX_STEPS} orders.`;
    if (steps.some((n) => !(n > 0) || n > 1000)) return 'Each cashback must be between ₹1 and ₹1000.';
    const min = parseFloat(body.MinOrderValue);
    if (!(min >= 0) || min > 100000) return 'Enter a valid minimum order value.';
    if (steps.some((n) => min > 0 && n >= min)) return 'Each cashback must be less than the minimum order value.';
    const title = String(body.Title || '').trim().slice(0, 80) || 'Welcome offer for you!';
    // Who it is for: only changed when sent (an older admin page doesn't send it).
    const aud = body.Audience !== undefined ? Audience.normalize(body.Audience || {}) : null;
    if (aud && aud.error) return aud.error;
    await queryAsync(
        'UPDATE WelcomeOffer SET Enabled = ?, Title = ?, MinOrderValue = ?, StepsJson = ? WHERE ID = 1',
        [body.Enabled ? 1 : 0, title, money(min), JSON.stringify(steps.map(money))]);
    if (aud) {
        await queryAsync('UPDATE WelcomeOffer SET AudienceJson = ? WHERE ID = 1',
            [Audience.isEveryone(aud.audience) ? null : JSON.stringify(aud.audience)]);
    }
    return null;
}

async function ordersCounted(userId) {
    if (!userId) return 0;
    const [row] = await queryAsync(
        `SELECT COUNT(*) AS n FROM Orders WHERE UserID = ? AND OrderStatus NOT IN (${NOT_COUNTED.join(',')})`, [userId]);
    return Number(row && row.n) || 0;
}

/**
 * True when the customer joined with a working referral code and refer & earn is on: they get the
 * referral reward instead of the welcome offer.
 */
async function joinedWithReferral(userId) {
    if (!userId) return false;
    const [row] = await queryAsync(
        `SELECT 1 AS yes FROM Users n
           JOIN Users r ON r.MyReferralCode IS NOT NULL AND r.MyReferralCode <> '' AND UPPER(r.MyReferralCode) = UPPER(TRIM(n.ReferredBy))
           JOIN ReferralConfigurations c ON c.ConfigID = 1 AND c.IsEnabled = 1
          WHERE n.UserID = ? AND n.ReferredBy IS NOT NULL AND TRIM(n.ReferredBy) NOT IN ('', 'NA', 'na')
          LIMIT 1`, [userId]).catch(() => []);
    return !!row;
}

/** The offer as this customer sees it: which order is next and its cashback. */
async function forUser(userId) {
    const cfg = await config();
    const placed = await ordersCounted(userId);
    const nextIndex = placed < cfg.Steps.length ? placed : null;
    const referral = await joinedWithReferral(userId);
    const inAudience = await Audience.matches(cfg.Audience, userId).catch(() => false);
    // Customers never see the audience (it can hold other customers' mobile numbers).
    const { Audience: _aud, AudienceText: _text, ...publicCfg } = cfg;
    return {
        ...publicCfg,
        Type: 'cashback',
        OrdersPlaced: placed,
        NextStep: nextIndex == null ? null : nextIndex + 1,
        NextDiscount: nextIndex == null ? 0 : cfg.Steps[nextIndex],
        NextCashback: nextIndex == null ? 0 : cfg.Steps[nextIndex],
        Active: cfg.Enabled && nextIndex != null && cfg.Steps.length > 0 && !referral && inAudience,
        NotForReferral: referral,
        NotInAudience: !inAudience,
    };
}

/** Discount for this bill: itemsTotal is the items total after coupons and cart offers. */
/**
 * Welcome cashback for this bill (itemsTotal = items total after coupons and cart offers, without
 * products marked "welcome offer not applicable"). Never a discount: Discount is always 0.
 */
async function forBill(userId, itemsTotal) {
    const offer = await forUser(userId);
    if (!offer.Active) return { Discount: 0, Cashback: 0, Step: null, Offer: null };
    const reached = itemsTotal >= offer.MinOrderValue;
    const cashback = reached ? money(Math.min(offer.NextCashback, itemsTotal)) : 0;
    return {
        Discount: 0,
        Cashback: cashback,
        Step: cashback > 0 ? offer.NextStep : null,
        Offer: {
            Type: 'cashback',
            Title: offer.Title,
            Step: offer.NextStep,
            TotalSteps: offer.Steps.length,
            Discount: offer.NextCashback, // older apps read this name
            Cashback: offer.NextCashback,
            MinOrderValue: offer.MinOrderValue,
            Applied: cashback > 0,
            AmountNeeded: reached ? 0 : money(offer.MinOrderValue - itemsTotal),
        },
    };
}

/**
 * Pays the welcome cashback of a delivered order into the customer's wallet, once.
 * @returns {Promise<number>} the amount paid now (0 when nothing was due or it was already paid)
 */
async function payCashback(orderId) {
    const conn = await new Promise((res, rej) => pool.getConnection((e, c) => (e ? rej(e) : res(c))));
    const run = (sql, params = []) => new Promise((res, rej) => conn.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
    try {
        await run('START TRANSACTION');
        // Claim it first: only one caller can flip WelcomeCashbackPaidAt.
        const claim = await run(
            `UPDATE Orders SET WelcomeCashbackPaidAt = NOW()
              WHERE OrderID = ? AND OrderStatus = 1 AND WelcomeCashback > 0 AND WelcomeCashbackPaidAt IS NULL`, [orderId]);
        if (!claim.affectedRows) { await run('ROLLBACK'); return 0; }
        const [order] = await run('SELECT UserID, WelcomeCashback, WelcomeStep FROM Orders WHERE OrderID = ?', [orderId]);
        const amount = money(order.WelcomeCashback);
        const step = Number(order.WelcomeStep) || 1;
        await run(
            `INSERT INTO Wallets (UserID, Amount, Credited_Debited, ContentType, ContentID, Description, IsExpired, CreatedAt)
             VALUES (?, ?, 1, ?, ?, ?, 0, NOW())`,
            [order.UserID, amount, WELCOME_CASHBACK, orderId, `Welcome cashback: ${ordinal(step)} order #${orderId}`]);
        await run('UPDATE Users SET WalletAmount = COALESCE(WalletAmount, 0) + ? WHERE UserID = ?', [amount, order.UserID]);
        await run('COMMIT');
        try {
            const CommonController = require('../controllers/CommonController');
            await CommonController.Send_Notification({
                Title: '🎁 Welcome cashback added',
                Message: `₹${amount % 1 ? amount.toFixed(2) : amount} ClikGett Cash for your ${ordinal(step)} order is in your wallet.`,
            }, order.UserID, 'orders');
        } catch (e) { console.error('[WelcomeOffer] notification failed:', e.message); }
        return amount;
    } catch (err) {
        await run('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
}

/** Orders that used the offer, per step: how many and how much was given. */
async function stats() {
    // Given = cashback paid (delivered orders) + discounts on orders from before Dec 2026.
    const rows = await queryAsync(
        `SELECT WelcomeStep AS Step, COUNT(*) AS Orders,
                COALESCE(SUM(CASE WHEN WelcomeCashbackPaidAt IS NOT NULL THEN WelcomeCashback ELSE WelcomeDiscount END), 0) AS Amount,
                COUNT(DISTINCT UserID) AS Customers
           FROM Orders
          WHERE (WelcomeCashbackPaidAt IS NOT NULL OR WelcomeDiscount > 0) AND OrderStatus NOT IN (${NOT_COUNTED.join(',')})
          GROUP BY WelcomeStep ORDER BY WelcomeStep`).catch(() => []);
    const steps = rows.map((r) => ({ Step: Number(r.Step), Orders: Number(r.Orders), Amount: money(r.Amount), Customers: Number(r.Customers) }));
    return {
        Steps: steps,
        TotalOrders: steps.reduce((n, s) => n + s.Orders, 0),
        TotalAmount: money(steps.reduce((n, s) => n + s.Amount, 0)),
    };
}

module.exports = { config, save, forUser, forBill, payCashback, joinedWithReferral, stats, MAX_STEPS, WELCOME_CASHBACK };
