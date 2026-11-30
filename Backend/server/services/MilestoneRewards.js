'use strict';
// Milestone rewards (admin → Milestones): "complete N delivered orders, get ₹X ClikGett Cash".
//
// Each milestone counts the customer's delivered orders over a period:
//   lifetime - all their orders (paid once, ever)
//   week     - this week, Monday to Sunday (paid once per week)
//   month    - this calendar month (paid once per month)
//   year     - this calendar year (paid once per year)
// Periods are in India time. Optional: only orders of at least MinOrderValue (item total) count,
// and the milestone is active only between StartDate and EndDate (orders delivered before the
// StartDate do not count).
//
// Runs after every delivered order (OrderLifecycle → runDeliveredRewards). Every active
// milestone the customer has reached in the current period and not yet been paid for is
// paid now.
//
// Paid once per customer per milestone per period: the UserRewards row (unique UserID +
// RewardID + PeriodKey) is written in the same transaction as the wallet credit, so a retry
// or two deliveries at the same moment can never pay twice.
//
// Ledger: Wallets ContentType 8 = milestone reward. Milestone cash does not expire.
const pool = require('../utils/db');

const MILESTONE = 8;
// Only milestones saved from the fixed admin page are paid. Older rows (any other type)
// pay nothing until an admin edits and saves them, so nothing is paid by surprise.
const WALLET_TYPES = ['wallet_credit'];
const DELIVERED = 1;
const PERIODS = ['lifetime', 'week', 'month', 'year'];
const PERIOD_WORDS = { lifetime: '', week: 'this week', month: 'this month', year: 'this year' };
const IST_MS = 330 * 60000;

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const rupees = (n) => `₹${Number(n).toFixed(Number(n) % 1 ? 2 : 0)}`;
const pad = (n) => String(n).padStart(2, '0');
// 'YYYY-MM-DD HH:MM:SS' (UTC) for comparing with stored UTC times.
const sqlUtc = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const istDay = (now) => new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);

/**
 * The current period of a milestone, in India time.
 * @returns {{ key: string, start: Date|null, end: Date|null }} start/end in UTC (null = no bound)
 */
function periodWindow(period, now = new Date()) {
    const ist = new Date(now.getTime() + IST_MS); // UTC fields = India wall clock
    const y = ist.getUTCFullYear();
    const m = ist.getUTCMonth();
    const fromIst = (Y, M, D) => new Date(Date.UTC(Y, M, D) - IST_MS); // India midnight → UTC
    if (period === 'week') {
        const dow = (ist.getUTCDay() + 6) % 7; // Monday = 0
        const start = fromIst(y, m, ist.getUTCDate() - dow);
        // ISO week number: the week's Thursday decides the year; week 1 holds the year's first Thursday.
        const thursday = new Date(Date.UTC(y, m, ist.getUTCDate() - dow + 3));
        const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
        const week = Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7);
        return { key: `${thursday.getUTCFullYear()}-W${pad(week)}`, start, end: new Date(start.getTime() + 7 * 86400000) };
    }
    if (period === 'month') return { key: `${y}-${pad(m + 1)}`, start: fromIst(y, m, 1), end: fromIst(y, m + 1, 1) };
    if (period === 'year') return { key: `${y}`, start: fromIst(y, 0, 1), end: fromIst(y + 1, 0, 1) };
    return { key: 'all', start: null, end: null };
}

/** Is the milestone switched on today (status and its optional start/end dates, India time)? */
function isActiveToday(reward, now = new Date()) {
    if (Number(reward.Status) !== 1) return false;
    const today = istDay(now);
    const day = (v) => (v ? (v instanceof Date ? new Date(v.getTime() + IST_MS).toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
    const from = day(reward.StartDate);
    const to = day(reward.EndDate);
    return !(from && today < from) && !(to && today > to);
}

/** Delivered orders that count for this milestone in its current period. */
async function countFor(userId, reward, now = new Date()) {
    const win = periodWindow(reward.Period, now);
    const where = ['UserID = ?', 'OrderStatus = ?'];
    const params = [userId, DELIVERED];
    const when = 'COALESCE(Delivered_Cancelled_datetime, deliveredDateTime, CreatedAt)';
    if (win.start) { where.push(`${when} >= ?`); params.push(sqlUtc(win.start)); }
    if (win.end) { where.push(`${when} < ?`); params.push(sqlUtc(win.end)); }
    if (reward.StartDate) {
        // From the start date (India midnight) onwards.
        const from = String(reward.StartDate instanceof Date ? new Date(reward.StartDate.getTime() + IST_MS).toISOString() : reward.StartDate).slice(0, 10);
        where.push(`${when} >= ?`);
        params.push(sqlUtc(new Date(Date.parse(`${from}T00:00:00Z`) - IST_MS)));
    }
    const min = parseFloat(reward.MinOrderValue);
    if (min > 0) { where.push('COALESCE(SubTotal, GrandTotal, 0) >= ?'); params.push(min); }
    const [row] = await query(`SELECT COUNT(*) AS n FROM Orders WHERE ${where.join(' AND ')}`, params);
    return { count: Number(row && row.n) || 0, periodKey: win.key, periodEnd: win.end };
}

/** "5 orders", "5 orders this month", "5 orders of ₹199+ this week" */
function goalText(reward) {
    const n = Number(reward.TriggerValue);
    const min = parseFloat(reward.MinOrderValue);
    const words = PERIOD_WORDS[reward.Period] || '';
    return `${n} order${n === 1 ? '' : 's'}${min > 0 ? ` of ${rupees(min)}+` : ''}${words ? ` ${words}` : ''}`;
}

/** Pays one milestone inside a transaction; returns true if it was paid now. */
async function payMilestone(userId, reward, orderCount, periodKey) {
    const amount = Math.round(Number(reward.RewardValue) * 100) / 100;
    const conn = await new Promise((res, rej) => pool.getConnection((e, c) => (e ? rej(e) : res(c))));
    const run = (sql, params = []) => new Promise((res, rej) => conn.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
    try {
        await run('START TRANSACTION');
        // INSERT IGNORE: if this customer already has a row for this milestone and period, nothing happens.
        const claimed = await run(
            `INSERT IGNORE INTO UserRewards (UserID, RewardID, PeriodKey, CurrentProgress, IsCompleted, IsClaimed, CompletedAt, ClaimedAt)
             VALUES (?, ?, ?, ?, 1, 1, NOW(), NOW())`,
            [userId, reward.RewardID, periodKey, orderCount]);
        if (!claimed.affectedRows) {
            await run('ROLLBACK');
            return false;
        }
        if (amount > 0) {
            await run(
                `INSERT INTO Wallets (UserID, Amount, Credited_Debited, ContentType, ContentID, Description, IsExpired, CreatedAt)
                 VALUES (?, ?, 1, ?, ?, ?, 0, NOW())`,
                [userId, amount, MILESTONE, reward.RewardID,
                    `Milestone reward: ${reward.RewardName} (${goalText(reward)})`]);
            await run('UPDATE Users SET WalletAmount = COALESCE(WalletAmount, 0) + ? WHERE UserID = ?', [amount, userId]);
        }
        await run('COMMIT');
        return true;
    } catch (err) {
        await run('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
}

/**
 * Pays every milestone the customer has reached in its current period and not been paid yet.
 * @returns {Promise<Array<{RewardID:number, RewardName:string, Amount:number}>>} what was paid now
 */
async function awardForUser(userId, now = new Date()) {
    if (!userId) return [];
    const rewards = await query(
        `SELECT * FROM Rewards
          WHERE Status = 1 AND TriggerType = 'order_count' AND TriggerValue > 0 AND RewardType IN (?)
          ORDER BY TriggerValue ASC`, [WALLET_TYPES]);

    const paid = [];
    for (const reward of rewards) {
        if (!isActiveToday(reward, now)) continue;
        try {
            const { count, periodKey } = await countFor(userId, reward, now);
            if (count < Number(reward.TriggerValue)) continue;
            if (await payMilestone(userId, reward, count, periodKey)) {
                paid.push({ RewardID: reward.RewardID, RewardName: reward.RewardName, Amount: Number(reward.RewardValue), Goal: goalText(reward) });
            }
        } catch (err) {
            console.error(`[Milestones] paying reward ${reward.RewardID} to user ${userId} failed:`, err.message);
        }
    }

    for (const p of paid) {
        const CommonController = require('../controllers/CommonController');
        await CommonController.Send_Notification({
            Title: `🎉 ${p.RewardName} unlocked!`,
            Message: p.Amount > 0
                ? `You've completed ${p.Goal}. ${rupees(p.Amount)} ClikGett Cash has been added to your wallet.`
                : `You've completed ${p.Goal} and unlocked ${p.RewardName}.`,
        }, userId, 'orders').catch((e) => console.error('[Milestones] notification failed:', e.message));
    }
    return paid;
}

module.exports = { awardForUser, periodWindow, isActiveToday, countFor, goalText, MILESTONE, WALLET_TYPES, PERIODS };
