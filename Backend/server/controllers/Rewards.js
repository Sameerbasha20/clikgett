const mysql = require('mysql');
require('dotenv').config();

const pool = require('../utils/db');
const MilestoneRewards = require('../services/MilestoneRewards');
const PERIOD_NAMES = { lifetime: 'in total', week: 'in a week', month: 'in a month', year: 'in a year' };
const queryAsync = (sql, params = []) => new Promise((resolve, reject) => pool.query(sql, params, (e, r) => (e ? reject(e) : resolve(r))));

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
    const period = body.Period === undefined || body.Period === '' ? 'lifetime' : String(body.Period);
    if (!MilestoneRewards.PERIODS.includes(period)) return { error: 'Choose when orders count: in total, in a week, in a month or in a year' };
    let minOrder = null;
    if (body.MinOrderValue !== undefined && body.MinOrderValue !== null && String(body.MinOrderValue).trim() !== '') {
        minOrder = Number(body.MinOrderValue);
        if (!Number.isFinite(minOrder) || minOrder < 0 || minOrder > 100000) return { error: 'Minimum order value must be between ₹0 and ₹100000' };
        minOrder = minOrder > 0 ? Math.round(minOrder * 100) / 100 : null;
    }
    const date = (v) => {
        const t = String(v || '').trim();
        if (!t) return null;
        return /^\d{4}-\d{2}-\d{2}$/.test(t) && !isNaN(Date.parse(t)) ? t : undefined;
    };
    const startDate = date(body.StartDate);
    const endDate = date(body.EndDate);
    if (startDate === undefined || endDate === undefined) return { error: 'Dates must be valid (YYYY-MM-DD)' };
    if (startDate && endDate && endDate < startDate) return { error: 'The end date cannot be before the start date' };
    const money = Number.isInteger(amount) ? amount : amount.toFixed(2);
    const minText = minOrder ? ` of ₹${minOrder}+` : '';
    return {
        value: {
            RewardName: name,
            TriggerValue: orders,
            RewardValue: Math.round(amount * 100) / 100,
            Period: period,
            MinOrderValue: minOrder,
            StartDate: startDate,
            EndDate: endDate,
            Description: String(body.Description || '').trim().slice(0, 500)
                || `Get ₹${money} ClikGett Cash on completing ${orders} orders${minText} ${PERIOD_NAMES[period]}`.replace(' in total', ''),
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

        pool.query("SELECT RewardID FROM Rewards WHERE TriggerType = 'order_count' AND TriggerValue = ? AND Period = ? AND Status = 1", [m.TriggerValue, m.Period], (dupErr, dup) => {
            if (dupErr) {
                console.error('Error checking milestone:', dupErr);
                return res.status(500).json({ Status: 0, Message: `Error creating milestone: ${dupErr.sqlMessage || dupErr.message}` });
            }
            if (dup.length && m.Status === 1) {
                return res.status(400).json({ Status: 0, Message: `An active milestone for ${m.TriggerValue} orders ${PERIOD_NAMES[m.Period]} already exists. Edit that one instead.` });
            }
            pool.query(
                `INSERT INTO Rewards (RewardName, RewardType, TriggerType, TriggerValue, RewardValue, Description, Status, Period, MinOrderValue, StartDate, EndDate, CreatedAt, UpdatedAt)
                 VALUES (?, 'wallet_credit', 'order_count', ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
                [m.RewardName, m.TriggerValue, m.RewardValue, m.Description, m.Status, m.Period, m.MinOrderValue, m.StartDate, m.EndDate],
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
            `SELECT RewardID FROM Rewards WHERE TriggerType = 'order_count' AND TriggerValue = ? AND Period = ? AND Status = 1 AND RewardID <> ?`,
            [m.TriggerValue, m.Period, rewardId],
            (dupErr, dup) => {
                if (dupErr) {
                    console.error('Error checking milestone:', dupErr);
                    return res.status(500).json({ Status: 0, Message: `Error updating milestone: ${dupErr.sqlMessage || dupErr.message}` });
                }
                if (dup.length && m.Status === 1) {
                    return res.status(400).json({ Status: 0, Message: `Another active milestone already uses ${m.TriggerValue} orders ${PERIOD_NAMES[m.Period]}.` });
                }
                pool.query(
                    `UPDATE Rewards
                        SET RewardName = ?, RewardType = 'wallet_credit', TriggerType = 'order_count', TriggerValue = ?,
                            RewardValue = ?, Description = ?, Status = ?, Period = ?, MinOrderValue = ?, StartDate = ?, EndDate = ?, UpdatedAt = NOW()
                      WHERE RewardID = ?`,
                    [m.RewardName, m.TriggerValue, m.RewardValue, m.Description, m.Status, m.Period, m.MinOrderValue, m.StartDate, m.EndDate, rewardId],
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

    
    // The customer's progress on each active milestone, counted in that milestone's own period
    // (all time, this week, this month or this year). Same response shape as before.
    getMyMilestones: async (req, res) => {
        try {
            const userId = req.UserID || req.query.UserID || (req.user && req.user.UserID);
            if (!userId) {
                return res.status(400).json({ Status: 0, Message: "UserID is required" });
            }
            const [total] = await queryAsync("SELECT COUNT(*) as OrderCount FROM Orders WHERE UserID = ? AND OrderStatus = 1", [userId]);
            const orderCount = parseInt(total && total.OrderCount, 10) || 0;
            const rewards = await queryAsync(
                `SELECT * FROM Rewards
                  WHERE Status = 1 AND TriggerType = 'order_count' AND TriggerValue > 0 AND RewardType = 'wallet_credit'
                  ORDER BY TriggerValue ASC`);
            const now = new Date();
            const milestones = [];
            for (const r of rewards) {
                if (!MilestoneRewards.isActiveToday(r, now)) continue;
                const { count, periodKey, periodEnd } = await MilestoneRewards.countFor(userId, r, now);
                const [claim] = await queryAsync('SELECT IsClaimed, ClaimedAt FROM UserRewards WHERE UserID = ? AND RewardID = ? AND PeriodKey = ?', [userId, r.RewardID, periodKey]);
                const target = parseFloat(r.TriggerValue);
                milestones.push({
                    RewardID: r.RewardID,
                    RewardName: r.RewardName,
                    // The app shows "₹X ClikGett Cash" for wallet_cashback; the admin saves wallet_credit.
                    RewardType: 'wallet_cashback',
                    TriggerValue: target,
                    RewardValue: parseFloat(r.RewardValue),
                    Description: r.Description,
                    Period: r.Period || 'lifetime',
                    PeriodEndsAt: periodEnd,
                    MinOrderValue: r.MinOrderValue === null ? null : parseFloat(r.MinOrderValue),
                    CurrentOrders: count,
                    RemainingOrders: Math.max(0, target - count),
                    IsCompleted: count >= target,
                    IsPaid: !!(claim && Number(claim.IsClaimed) === 1),
                    ProgressPercentage: Math.min(100, Math.round((count / target) * 100)),
                });
            }
            const nextMilestone = milestones.find((m) => !m.IsCompleted) || milestones[milestones.length - 1] || null;
            return res.json({ Status: 1, TotalDeliveredOrders: orderCount, NextMilestone: nextMilestone, Milestones: milestones });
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
