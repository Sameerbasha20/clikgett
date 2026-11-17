const mysql = require('mysql');
require('dotenv').config();

const pool = require('../utils/db');

const queryAsync = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        pool.query(sql, params, (err, rows) => {
            if (err) return reject(err);
            resolve(rows);
        });
    });
};

const moment = require('moment');

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const parseBenefits = (v) => {
    if (Array.isArray(v)) return v;
    try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; }
};

const MembershipController = {
    /** All plans, including archived ones (admin list), in display order. */
    getPlans: async (req, res) => {
        try {
            const plans = await queryAsync(
                `SELECT mp.*,
                        (SELECT COUNT(*) FROM UserMemberships um WHERE um.PlanID = mp.PlanID AND um.EndDate >= NOW() AND um.CancelledAt IS NULL) AS ActiveMembers
                   FROM MembershipPlans mp ORDER BY mp.Archived ASC, mp.SortOrder ASC, mp.Price ASC`);
            plans.forEach((p) => { p.Benefits = parseBenefits(p.Benefits); });
            return res.json({ Status: 1, Plans: plans || [] });
        } catch (err) {
            console.error('Error fetching membership plans:', err);
            return res.status(500).json({ Status: 0, Message: 'Error fetching membership plans' });
        }
    },

    /**
     * Create or update a plan: price, duration, free delivery (with an optional minimum order and number of
     * free deliveries per membership period), extra cashback (with an optional cap per order), and how the
     * plan looks in the app (description, benefit list, colour, image, order, archived).
     */
    savePlan: async (req, res) => {
        try {
            const b = req.body || {};
            const name = String(b.PlanName || '').trim();
            const price = parseFloat(b.Price);
            const days = parseInt(b.DurationDays, 10);
            const cashback = parseFloat(b.ExtraCashbackPercentage || 0);
            if (!name || !(price > 0) || !(days > 0) || cashback < 0 || cashback > 50) {
                return res.status(400).json({ Status: 0, Message: 'Name, a price above 0, days above 0 and cashback between 0 and 50% are required' });
            }
            const minOrder = num(b.MemberFreeDeliveryMinOrder);
            const capCashback = num(b.MaxCashbackPerOrder);
            const perCycle = num(b.FreeDeliveriesPerCycle);
            if ((minOrder !== null && !(minOrder >= 0)) || (capCashback !== null && !(capCashback >= 0))) {
                return res.status(400).json({ Status: 0, Message: 'Minimum order and cashback cap cannot be negative' });
            }
            if (perCycle !== null && !(Number.isInteger(perCycle) && perCycle >= 1 && perCycle <= 1000)) {
                return res.status(400).json({ Status: 0, Message: 'Free deliveries per period must be a whole number from 1 (leave empty for unlimited)' });
            }
            const benefits = parseBenefits(b.Benefits).map((x) => String(x).trim()).filter(Boolean).slice(0, 10);
            const color = b.Color ? String(b.Color).trim() : null;
            if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) return res.status(400).json({ Status: 0, Message: 'Colour must look like #16A34A' });
            const row = {
                PlanName: name,
                Price: price,
                DurationDays: days,
                FreeDelivery: b.FreeDelivery ? 1 : 0,
                ExtraCashbackPercentage: cashback,
                Status: b.Status === 0 || b.Status === '0' || b.Status === false ? 0 : 1,
                Description: b.Description ? String(b.Description).trim().slice(0, 500) : null,
                Benefits: JSON.stringify(benefits),
                Color: color,
                ImageUrl: b.ImageUrl ? String(b.ImageUrl).trim().slice(0, 500) : null,
                SortOrder: parseInt(b.SortOrder, 10) || 0,
                Archived: b.Archived ? 1 : 0,
                MemberFreeDeliveryMinOrder: minOrder && minOrder > 0 ? minOrder : null,
                MaxCashbackPerOrder: capCashback && capCashback > 0 ? capCashback : null,
                FreeDeliveriesPerCycle: perCycle,
            };
            if (row.Archived) row.Status = 0; // archived plans can't be bought
            if (b.PlanID) {
                await queryAsync('UPDATE MembershipPlans SET ? WHERE PlanID = ?', [row, b.PlanID]);
                return res.json({ Status: 1, Message: 'Plan updated' });
            }
            const result = await queryAsync('INSERT INTO MembershipPlans SET ?', [row]);
            return res.json({ Status: 1, Message: 'Plan created', PlanID: result.insertId });
        } catch (err) {
            console.error('Error saving membership plan:', err);
            return res.status(500).json({ Status: 0, Message: 'Error saving membership plan' });
        }
    },

    /** Deletes a plan nobody ever had; otherwise archives it so history stays intact. */
    deletePlan: async (req, res) => {
        try {
            const planId = parseInt((req.body || {}).PlanID, 10);
            if (!planId) return res.status(400).json({ Status: 0, Message: 'PlanID is required' });
            const [used] = await queryAsync('SELECT COUNT(*) AS n FROM UserMemberships WHERE PlanID = ?', [planId]);
            if (Number(used.n) > 0) {
                await queryAsync('UPDATE MembershipPlans SET Archived = 1, Status = 0 WHERE PlanID = ?', [planId]);
                return res.json({ Status: 1, Archived: true, Message: 'Customers have had this plan, so it was archived instead of deleted' });
            }
            await queryAsync('DELETE FROM membership_category_discounts WHERE PlanID = ?', [planId]);
            await queryAsync('DELETE FROM membership_product_prices WHERE PlanID = ?', [planId]);
            await queryAsync('DELETE FROM MembershipPlans WHERE PlanID = ?', [planId]);
            return res.json({ Status: 1, Message: 'Plan deleted' });
        } catch (err) {
            console.error('Error deleting membership plan:', err);
            return res.status(500).json({ Status: 0, Message: 'Error deleting membership plan' });
        }
    },

    /** Members: active ones by default; ?all=1 also lists ended / cancelled; ?q= filters by name or mobile. */
    getMembers: async (req, res) => {
        try {
            const all = String(req.query.all || '') === '1';
            const search = String(req.query.q || '').trim();
            const where = [all ? '1 = 1' : '(um.EndDate >= NOW() AND um.CancelledAt IS NULL)'];
            const params = [];
            if (search) {
                where.push("(u.MobileNumber LIKE ? OR CONCAT(IFNULL(u.FirstName,''), ' ', IFNULL(u.LastName,'')) LIKE ?)");
                params.push(`%${search}%`, `%${search}%`);
            }
            const rows = await queryAsync(
                `SELECT um.UserMembershipID, um.UserID, um.PlanID, mp.PlanName, um.Price, um.StartDate, um.EndDate,
                        um.Source, um.AdminNote, um.CancelledAt,
                        CASE WHEN um.CancelledAt IS NOT NULL THEN 'Cancelled' WHEN um.EndDate < NOW() THEN 'Ended'
                             WHEN um.StartDate > NOW() THEN 'Upcoming' ELSE 'Active' END AS State,
                        TRIM(CONCAT(IFNULL(u.FirstName,''), ' ', IFNULL(u.LastName,''))) AS CustomerName, u.MobileNumber
                   FROM UserMemberships um
                   JOIN MembershipPlans mp ON mp.PlanID = um.PlanID
                   LEFT JOIN Users u ON u.UserID = um.UserID
                  WHERE ${where.join(' AND ')}
                  ORDER BY um.EndDate DESC LIMIT 500`, params);
            return res.json({ Status: 1, Members: rows });
        } catch (err) {
            console.error('Error fetching members:', err);
            return res.status(500).json({ Status: 0, Message: 'Error fetching members' });
        }
    },

    /** Admin gives a customer a plan (free, e.g. goodwill). Starts now, or after their current plan ends. */
    grantMember: async (req, res) => {
        try {
            const b = req.body || {};
            const planId = parseInt(b.PlanID, 10);
            const mobile = String(b.MobileNumber || '').replace(/\D/g, '').slice(-10);
            const days = b.Days ? parseInt(b.Days, 10) : null;
            if (!planId || !/^[6-9][0-9]{9}$/.test(mobile)) return res.status(400).json({ Status: 0, Message: 'Choose a plan and enter the 10-digit mobile number of the customer' });
            if (days !== null && !(days >= 1 && days <= 3650)) return res.status(400).json({ Status: 0, Message: 'Days must be between 1 and 3650' });
            const [plan] = await queryAsync('SELECT * FROM MembershipPlans WHERE PlanID = ? AND Archived = 0', [planId]);
            if (!plan) return res.status(404).json({ Status: 0, Message: 'Plan not found' });
            const [user] = await queryAsync('SELECT UserID FROM Users WHERE MobileNumber = ? LIMIT 1', [mobile]);
            if (!user) return res.status(404).json({ Status: 0, Message: 'No customer with this mobile number' });
            const [current] = await queryAsync(
                'SELECT EndDate FROM UserMemberships WHERE UserID = ? AND EndDate >= NOW() AND CancelledAt IS NULL ORDER BY EndDate DESC LIMIT 1', [user.UserID]);
            const start = current ? moment(current.EndDate) : moment();
            const end = start.clone().add(days || parseInt(plan.DurationDays, 10) || 30, 'days');
            await queryAsync(
                `INSERT INTO UserMemberships (UserID, PlanID, Price, StartDate, EndDate, RazorpayOrderID, Source, AdminNote, ChangedByAdminID)
                 VALUES (?, ?, 0, ?, ?, ?, 'admin', ?, ?)`,
                [user.UserID, planId, start.format('YYYY-MM-DD HH:mm:ss'), end.format('YYYY-MM-DD HH:mm:ss'),
                    `ADMIN-${Date.now()}-${user.UserID}`, String(b.Note || 'Given by admin').slice(0, 255), req.AdminID || null]);
            return res.json({ Status: 1, Message: `${plan.PlanName} given until ${end.format('D MMM YYYY')}` });
        } catch (err) {
            console.error('Error granting membership:', err);
            return res.status(500).json({ Status: 0, Message: 'Error giving the membership' });
        }
    },

    /** Adds days to a membership. */
    extendMember: async (req, res) => {
        try {
            const b = req.body || {};
            const id = parseInt(b.UserMembershipID, 10);
            const days = parseInt(b.Days, 10);
            if (!id || !(days >= 1 && days <= 3650)) return res.status(400).json({ Status: 0, Message: 'Enter the number of days to add (1-3650)' });
            const [m] = await queryAsync('SELECT * FROM UserMemberships WHERE UserMembershipID = ?', [id]);
            if (!m) return res.status(404).json({ Status: 0, Message: 'Membership not found' });
            if (m.CancelledAt) return res.status(400).json({ Status: 0, Message: 'This membership was cancelled; give a new one instead' });
            const base = moment.max(moment(m.EndDate), moment());
            const end = base.clone().add(days, 'days');
            const note = `${String(b.Note || 'Extended by admin').slice(0, 200)} (+${days} days)`;
            await queryAsync('UPDATE UserMemberships SET EndDate = ?, AdminNote = ?, ChangedByAdminID = ? WHERE UserMembershipID = ?',
                [end.format('YYYY-MM-DD HH:mm:ss'), note, req.AdminID || null, id]);
            return res.json({ Status: 1, Message: `Extended until ${end.format('D MMM YYYY')}` });
        } catch (err) {
            console.error('Error extending membership:', err);
            return res.status(500).json({ Status: 0, Message: 'Error extending the membership' });
        }
    },

    /** Ends a membership now (no refund is made here). */
    cancelMember: async (req, res) => {
        try {
            const b = req.body || {};
            const id = parseInt(b.UserMembershipID, 10);
            if (!id) return res.status(400).json({ Status: 0, Message: 'UserMembershipID is required' });
            const r = await queryAsync(
                `UPDATE UserMemberships SET CancelledAt = NOW(), EndDate = LEAST(EndDate, NOW()), AdminNote = ?, ChangedByAdminID = ?
                  WHERE UserMembershipID = ? AND CancelledAt IS NULL`,
                [String(b.Note || 'Cancelled by admin').slice(0, 255), req.AdminID || null, id]);
            if (!r.affectedRows) return res.status(404).json({ Status: 0, Message: 'Membership not found or already cancelled' });
            return res.json({ Status: 1, Message: 'Membership cancelled' });
        } catch (err) {
            console.error('Error cancelling membership:', err);
            return res.status(500).json({ Status: 0, Message: 'Error cancelling the membership' });
        }
    },

    /** Category discounts of a plan (% off every product in the category for members). */
    getCategoryDiscounts: async (req, res) => {
        try {
            const planId = parseInt(req.params.planId, 10);
            const rows = await queryAsync(
                `SELECT d.ID, d.PlanID, d.CategoryID, c.CategoryName, d.DiscountPercent, d.Status
                   FROM membership_category_discounts d LEFT JOIN Categories c ON c.CategoryID = d.CategoryID
                  WHERE d.PlanID = ? ORDER BY c.CategoryName`, [planId]);
            return res.json({ Status: 1, Discounts: rows });
        } catch (err) {
            console.error('Error fetching category discounts:', err);
            return res.status(500).json({ Status: 0, Message: 'Error fetching category discounts' });
        }
    },

    saveCategoryDiscount: async (req, res) => {
        try {
            const b = req.body || {};
            const planId = parseInt(b.PlanID, 10);
            const categoryId = parseInt(b.CategoryID, 10);
            const pct = parseFloat(b.DiscountPercent);
            if (!planId || !categoryId || !(pct > 0 && pct <= 90)) return res.status(400).json({ Status: 0, Message: 'Choose a plan and category, and a discount between 0.1% and 90%' });
            const [cat] = await queryAsync('SELECT CategoryID FROM Categories WHERE CategoryID = ?', [categoryId]);
            if (!cat) return res.status(404).json({ Status: 0, Message: 'Category not found' });
            await queryAsync(
                `INSERT INTO membership_category_discounts (PlanID, CategoryID, DiscountPercent, Status) VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE DiscountPercent = VALUES(DiscountPercent), Status = VALUES(Status)`,
                [planId, categoryId, pct, b.Status === 0 || b.Status === '0' ? 0 : 1]);
            return res.json({ Status: 1, Message: 'Category discount saved' });
        } catch (err) {
            console.error('Error saving category discount:', err);
            return res.status(500).json({ Status: 0, Message: 'Error saving category discount' });
        }
    },

    deleteCategoryDiscount: async (req, res) => {
        try {
            const id = parseInt((req.body || {}).ID, 10);
            if (!id) return res.status(400).json({ Status: 0, Message: 'ID is required' });
            await queryAsync('DELETE FROM membership_category_discounts WHERE ID = ?', [id]);
            return res.json({ Status: 1, Message: 'Category discount removed' });
        } catch (err) {
            console.error('Error deleting category discount:', err);
            return res.status(500).json({ Status: 0, Message: 'Error deleting category discount' });
        }
    },

    /**
     * Get membership pricing configured for a specific product
     */
    getProductPricing: async (req, res) => {
        const productId = req.params.productId || req.query.ProductID;
        if (!productId) {
            return res.status(400).json({ Status: 0, Message: 'ProductID is required' });
        }

        try {
            const query = `
                SELECT mp.PlanID, mp.PlanName, mp.Price AS SubscriptionPrice, mp.DurationDays,
                       mpp.PriceID, mpp.ProductID, mpp.MembershipPrice,
                       COALESCE(mpp.Status, 1) AS Status,
                       mpp.UpdatedAt
                FROM MembershipPlans mp
                LEFT JOIN membership_product_prices mpp 
                       ON mp.PlanID = mpp.PlanID AND mpp.ProductID = ?
                WHERE mp.Status = 1
                ORDER BY mp.PlanID ASC
            `;
            const rows = await queryAsync(query, [productId]);
            return res.json({
                Status: 1,
                ProductID: parseInt(productId, 10),
                Plans: rows || []
            });
        } catch (err) {
            console.error('Error fetching product membership pricing:', err);
            return res.status(500).json({ Status: 0, Message: 'Error fetching product membership pricing' });
        }
    },

    /**
     * Save / Update product membership pricing
     */
    saveProductPricing: async (req, res) => {
        const { ProductID, items } = req.body;
        const pId = parseInt(ProductID, 10);
        if (!pId || isNaN(pId)) {
            return res.status(400).json({ Status: 0, Message: 'Valid ProductID is required' });
        }

        // Support array of items or single item
        const pricingItems = Array.isArray(items) ? items : [req.body];

        try {
            for (const item of pricingItems) {
                const planId = parseInt(item.PlanID, 10);
                if (!planId || isNaN(planId)) continue;

                const memberPriceStr = String(item.MembershipPrice || '').trim();
                const status = item.Status !== undefined ? parseInt(item.Status, 10) : 1;

                if (memberPriceStr === '' || memberPriceStr === 'null' || isNaN(parseFloat(memberPriceStr))) {
                    // If blank or removed, delete the entry
                    await queryAsync(
                        "DELETE FROM membership_product_prices WHERE ProductID = ? AND PlanID = ?",
                        [pId, planId]
                    );
                } else {
                    const memberPrice = parseFloat(memberPriceStr);
                    if (memberPrice < 0) {
                        return res.status(400).json({ Status: 0, Message: 'Membership price must be positive' });
                    }

                    await queryAsync(`
                        INSERT INTO membership_product_prices (PlanID, ProductID, MembershipPrice, Status, UpdatedAt)
                        VALUES (?, ?, ?, ?, NOW())
                        ON DUPLICATE KEY UPDATE
                            MembershipPrice = VALUES(MembershipPrice),
                            Status = VALUES(Status),
                            UpdatedAt = NOW()
                    `, [planId, pId, memberPrice, status]);
                }
            }

            return res.json({
                Status: 1,
                Message: 'Product membership pricing saved successfully'
            });
        } catch (err) {
            console.error('Error saving product membership pricing:', err);
            return res.status(500).json({ Status: 0, Message: 'Error saving product membership pricing' });
        }
    },

    /**
     * Delete product membership pricing
     */
    deleteProductPricing: async (req, res) => {
        const productId = req.params.productId || req.body.ProductID;
        const planId = req.params.planId || req.body.PlanID;
        const priceId = req.params.priceId || req.body.PriceID;

        try {
            if (priceId) {
                await queryAsync("DELETE FROM membership_product_prices WHERE PriceID = ?", [priceId]);
            } else if (productId && planId) {
                await queryAsync("DELETE FROM membership_product_prices WHERE ProductID = ? AND PlanID = ?", [productId, planId]);
            } else if (productId) {
                await queryAsync("DELETE FROM membership_product_prices WHERE ProductID = ?", [productId]);
            } else {
                return res.status(400).json({ Status: 0, Message: 'ProductID or PriceID required' });
            }

            return res.json({
                Status: 1,
                Message: 'Membership pricing removed successfully'
            });
        } catch (err) {
            console.error('Error deleting product membership pricing:', err);
            return res.status(500).json({ Status: 0, Message: 'Error deleting membership pricing' });
        }
    }
};

module.exports = MembershipController;
