const mysql = require('mysql');
require('dotenv').config();

const pool = require('../utils/db');

// Highest single milestone payout the admin can set (a typo guard: ₹50000 instead of ₹500).
const MAX_MILESTONE_RUPEES = 5000;

/** Checks the admin's milestone form. Returns { value } or { error }. */
function validateMilestone(body) {
    const name = String(body.RewardName || '').trim();
    const orders = Number(body.TriggerValue);
    const amount = Number(body.RewardValue);
    if (!name) return { error: 'Please enter a milestone name' };
    if (name.length > 100) return { error: 'The milestone name must be 100 characters or fewer' };
    if (!Number.isInteger(orders) || orders < 1 || orders > 10000) return { error: 'Orders needed must be a whole number from 1 to 10000' };
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'The ClikGett Cash amount must be more than ₹0' };
    if (amount > MAX_MILESTONE_RUPEES) return { error: `The ClikGett Cash amount can be at most ₹${MAX_MILESTONE_RUPEES}` };
    const status = Number(body.Status) === 0 ? 0 : 1;
    return {
        value: {
            RewardName: name,
            TriggerValue: orders,
            RewardValue: Math.round(amount * 100) / 100,
            Description: String(body.Description || '').trim().slice(0, 500)
                || `Get ₹${Number.isInteger(amount) ? amount : amount.toFixed(2)} ClikGett Cash on completing ${orders} orders`,
            Status: status,
        }
    };
}

const RewardsController = {
    getAllRewards: (req, res) => {
        const query = "SELECT * FROM Rewards ORDER BY TriggerValue ASC";
        pool.query(query, (err, results) => {
            if (err) {
                console.error('Error fetching rewards:', err);
                return res.status(500).json({ Status: 0, Message: 'Error fetching rewards' });
            }
            return res.json({ Status: 1, Rewards: results });
        });
    },

    getMilestoneConfig: (req, res) => {
        const query = "SELECT * FROM Rewards WHERE TriggerType = 'order_count' ORDER BY TriggerValue ASC";
        pool.query(query, (err, results) => {
            if (err) {
                console.error('Error fetching milestones:', err);
                return res.status(500).json({ Status: 0, Message: 'Error fetching milestones' });
            }
            return res.json({ Status: 1, Milestones: results });
        });
    },

    // Milestones are "N delivered orders → ₹X ClikGett Cash" (services/MilestoneRewards.js pays them).
    createReward: (req, res) => {
        const check = validateMilestone(req.body || {});
        if (check.error) return res.status(400).json({ Status: 0, Message: check.error });
        const m = check.value;

        pool.query("SELECT RewardID FROM Rewards WHERE TriggerType = 'order_count' AND TriggerValue = ? AND Status = 1", [m.TriggerValue], (dupErr, dup) => {
            if (dupErr) {
                console.error('Error checking milestone:', dupErr);
                return res.status(500).json({ Status: 0, Message: `Error creating milestone: ${dupErr.sqlMessage || dupErr.message}` });
            }
            if (dup.length && m.Status === 1) {
                return res.status(400).json({ Status: 0, Message: `An active milestone for ${m.TriggerValue} orders already exists. Edit that one instead.` });
            }
            pool.query(
                `INSERT INTO Rewards (RewardName, RewardType, TriggerType, TriggerValue, RewardValue, Description, Status, CreatedAt, UpdatedAt)
                 VALUES (?, 'wallet_credit', 'order_count', ?, ?, ?, ?, NOW(), NOW())`,
                [m.RewardName, m.TriggerValue, m.RewardValue, m.Description, m.Status],
                (err, result) => {
                    if (err) {
                        console.error('Error creating reward:', err);
                        return res.status(500).json({ Status: 0, Message: `Error creating milestone: ${err.sqlMessage || err.message}` });
                    }
                    return res.json({ Status: 1, Message: 'Milestone reward created successfully', RewardID: result.insertId });
                });
        });
    },

    updateReward: (req, res) => {
        const body = req.body || {};
        const rewardId = parseInt(body.RewardID || req.params.id, 10);
        if (!rewardId) {
            return res.status(400).json({ Status: 0, Message: 'RewardID is required' });
        }
        const check = validateMilestone(body);
        if (check.error) return res.status(400).json({ Status: 0, Message: check.error });
        const m = check.value;

        pool.query(
            `SELECT RewardID FROM Rewards WHERE TriggerType = 'order_count' AND TriggerValue = ? AND Status = 1 AND RewardID <> ?`,
            [m.TriggerValue, rewardId],
            (dupErr, dup) => {
                if (dupErr) {
                    console.error('Error checking milestone:', dupErr);
                    return res.status(500).json({ Status: 0, Message: `Error updating milestone: ${dupErr.sqlMessage || dupErr.message}` });
                }
                if (dup.length && m.Status === 1) {
                    return res.status(400).json({ Status: 0, Message: `Another active milestone already uses ${m.TriggerValue} orders.` });
                }
                pool.query(
                    `UPDATE Rewards
                        SET RewardName = ?, RewardType = 'wallet_credit', TriggerType = 'order_count', TriggerValue = ?,
                            RewardValue = ?, Description = ?, Status = ?, UpdatedAt = NOW()
                      WHERE RewardID = ?`,
                    [m.RewardName, m.TriggerValue, m.RewardValue, m.Description, m.Status, rewardId],
                    (err, result) => {
                        if (err) {
                            console.error('Error updating reward:', err);
                            return res.status(500).json({ Status: 0, Message: `Error updating milestone: ${err.sqlMessage || err.message}` });
                        }
                        if (!result.affectedRows) {
                            return res.status(404).json({ Status: 0, Message: 'Milestone not found' });
                        }
                        return res.json({ Status: 1, Message: 'Milestone updated successfully' });
                    });
            });
    },

    deleteReward: (req, res) => {
        const rewardId = req.params.id || req.body.RewardID;
        if (!rewardId) {
            return res.status(400).json({ Status: 0, Message: 'RewardID is required' });
        }

        pool.query("DELETE FROM Rewards WHERE RewardID = ?", [rewardId], (err, result) => {
            if (err) {
                console.error('Error deleting reward:', err);
                return res.status(500).json({ Status: 0, Message: 'Error deleting reward' });
            }
            return res.json({ Status: 1, Message: 'Reward deleted successfully' });
        });
    },

    
    getMyMilestones: async (req, res) => {
        try {
            const userId = req.UserID || req.query.UserID || (req.user && req.user.UserID);
            if (!userId) {
                return res.status(400).json({ Status: 0, Message: "UserID is required" });
            }

            // Count actual delivered/completed orders
            pool.query("SELECT COUNT(*) as OrderCount FROM Orders WHERE UserID = ? AND OrderStatus = 1", [userId], (cntErr, cntRows) => {
                if (cntErr) {
                    console.error("Error counting orders for milestones:", cntErr);
                    return res.status(500).json({ Status: 0, Message: "Error counting orders" });
                }

                const orderCount = (cntRows && cntRows.length > 0) ? parseInt(cntRows[0].OrderCount || 0) : 0;

                // Active order-count milestones set by the admin, with whether this customer was paid.
                // No milestones configured → an empty list (the app then hides the milestone card;
                // it no longer shows built-in example tiers that were never paid out).
                pool.query(
                    `SELECT r.*, ur.IsClaimed, ur.ClaimedAt
                       FROM Rewards r
                       LEFT JOIN UserRewards ur ON ur.RewardID = r.RewardID AND ur.UserID = ?
                      WHERE r.Status = 1 AND r.TriggerType = 'order_count' AND r.TriggerValue > 0
                        AND r.RewardType = 'wallet_credit'
                      ORDER BY r.TriggerValue ASC`, [userId], (rewErr, rewards) => {
                    if (rewErr) {
                        console.error("Error fetching rewards:", rewErr);
                        return res.status(500).json({ Status: 0, Message: "Error fetching rewards" });
                    }

                    const milestones = (rewards || []).map(r => {
                        const target = parseFloat(r.TriggerValue);
                        const isCompleted = orderCount >= target;
                        const remaining = Math.max(0, target - orderCount);
                        const progressPct = Math.min(100, Math.round((orderCount / target) * 100));

                        return {
                            RewardID: r.RewardID,
                            RewardName: r.RewardName,
                            // The app shows "₹X ClikGett Cash" for wallet_cashback; the admin saves wallet_credit.
                            RewardType: r.RewardType === 'wallet_credit' ? 'wallet_cashback' : r.RewardType,
                            TriggerValue: target,
                            RewardValue: parseFloat(r.RewardValue),
                            Description: r.Description,
                            CurrentOrders: orderCount,
                            RemainingOrders: remaining,
                            IsCompleted: isCompleted,
                            IsPaid: Number(r.IsClaimed) === 1,
                            ProgressPercentage: progressPct
                        };
                    });

                    // Next milestone to achieve
                    const nextMilestone = milestones.find(m => !m.IsCompleted) || milestones[milestones.length - 1] || null;

                    return res.json({
                        Status: 1,
                        TotalDeliveredOrders: orderCount,
                        NextMilestone: nextMilestone,
                        Milestones: milestones
                    });
                });
            });
        } catch (e) {
            console.error("Exception in getMyMilestones:", e);
            return res.status(500).json({ Status: 0, Message: "Server error" });
        }
    },

    getUserProgress: (req, res) => {
        const query = `
            SELECT ur.*, r.RewardName, r.RewardType, r.TriggerType, r.TriggerValue, r.RewardValue,
                   u.FirstName, u.LastName, u.MobileNumber
            FROM UserRewards ur
            LEFT JOIN Rewards r ON ur.RewardID = r.RewardID
            LEFT JOIN Users u ON ur.UserID = u.UserID
            ORDER BY ur.CreatedAt DESC
            LIMIT 100
        `;
        pool.query(query, (err, results) => {
            if (err) {
                console.error('Error fetching user milestone progress:', err);
                return res.status(500).json({ Status: 0, Message: 'Error fetching progress' });
            }
            return res.json({ Status: 1, Progress: results });
        });
    }
};

module.exports = RewardsController;
