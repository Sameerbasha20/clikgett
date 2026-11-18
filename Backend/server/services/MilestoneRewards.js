'use strict';
// Milestone rewards (admin → Milestones): "complete N delivered orders, get ₹X ClikGett Cash".
//
// Runs after every delivered order (OrderLifecycle → runDeliveredRewards). Every active
// order-count milestone the customer has reached and not yet been paid is paid now, so a
// customer who was already past a threshold when the milestone was created is paid on their
// next delivered order (decided by the store, Nov 2026).
//
// Paid once per customer per milestone: the UserRewards row (unique UserID + RewardID) is
// written in the same transaction as the wallet credit, so a retry or two deliveries at the
// same moment can never pay twice.
//
// Ledger: Wallets ContentType 8 = milestone reward. Milestone cash does not expire.
const pool = require('../utils/db');

const MILESTONE = 8;
// Only milestones saved from the fixed admin page are paid. Older rows (any other type)
// pay nothing until an admin edits and saves them, so nothing is paid by surprise.
const WALLET_TYPES = ['wallet_credit'];
const DELIVERED = 1;

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const rupees = (n) => `₹${Number(n).toFixed(Number(n) % 1 ? 2 : 0)}`;

async function deliveredOrderCount(userId) {
    const [row] = await query('SELECT COUNT(*) AS n FROM Orders WHERE UserID = ? AND OrderStatus = ?', [userId, DELIVERED]);
    return Number(row && row.n) || 0;
}

/** Pays one milestone inside a transaction; returns true if it was paid now. */
async function payMilestone(userId, reward, orderCount) {
    const amount = Math.round(Number(reward.RewardValue) * 100) / 100;
    const conn = await new Promise((res, rej) => pool.getConnection((e, c) => (e ? rej(e) : res(c))));
    const run = (sql, params = []) => new Promise((res, rej) => conn.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
    try {
        await run('START TRANSACTION');
        // INSERT IGNORE: if this customer already has a row for this milestone, nothing happens.
        const claimed = await run(
            `INSERT IGNORE INTO UserRewards (UserID, RewardID, CurrentProgress, IsCompleted, IsClaimed, CompletedAt, ClaimedAt)
             VALUES (?, ?, ?, 1, 1, NOW(), NOW())`,
            [userId, reward.RewardID, orderCount]);
        if (!claimed.affectedRows) {
            await run('ROLLBACK');
            return false;
        }
        if (amount > 0) {
            await run(
                `INSERT INTO Wallets (UserID, Amount, Credited_Debited, ContentType, ContentID, Description, IsExpired, CreatedAt)
                 VALUES (?, ?, 1, ?, ?, ?, 0, NOW())`,
                [userId, amount, MILESTONE, reward.RewardID,
                    `Milestone reward: ${reward.RewardName} (${Number(reward.TriggerValue)} orders)`]);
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
 * Pays every milestone the customer has reached and not been paid yet.
 * @returns {Promise<Array<{RewardID:number, RewardName:string, Amount:number}>>} what was paid now
 */
async function awardForUser(userId) {
    if (!userId) return [];
    const orderCount = await deliveredOrderCount(userId);
    if (orderCount <= 0) return [];

    const due = await query(
        `SELECT r.* FROM Rewards r
           LEFT JOIN UserRewards ur ON ur.RewardID = r.RewardID AND ur.UserID = ?
          WHERE r.Status = 1 AND r.TriggerType = 'order_count' AND r.TriggerValue > 0 AND r.TriggerValue <= ?
            AND r.RewardType IN (?) AND ur.UserRewardID IS NULL
          ORDER BY r.TriggerValue ASC`,
        [userId, orderCount, WALLET_TYPES]);

    const paid = [];
    for (const reward of due) {
        try {
            if (await payMilestone(userId, reward, orderCount)) {
                paid.push({ RewardID: reward.RewardID, RewardName: reward.RewardName, Amount: Number(reward.RewardValue) });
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
                ? `You've completed ${orderCount} orders. ${rupees(p.Amount)} ClikGett Cash has been added to your wallet.`
                : `You've completed ${orderCount} orders and unlocked ${p.RewardName}.`,
        }, userId, 'orders').catch((e) => console.error('[Milestones] notification failed:', e.message));
    }
    return paid;
}

module.exports = { awardForUser, MILESTONE, WALLET_TYPES };
