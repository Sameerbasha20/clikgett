// Dec admin updates: buy-more savings on order lines, milestones per week/month/year with a
// minimum order value and dates, store "close for a while" and planned closures.
// Test customers have no FCM token, so no real notification is sent.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_dec_admin_updates.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');
const Milestones = require('../services/MilestoneRewards');
const { dealFor } = require('../controllers/Orders');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
require('./testDatabaseGuard')();
const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const call = async (method, path, token, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
};
const utc = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const istInput = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16);

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `token ${jwt.sign({ AdminID: admin.AdminID }, process.env.SECRET_KEY, { expiresIn: 600 })}`;
    const stamp = Date.now() % 100000;
    const created = { users: [], rewards: [], closures: [] };
    const [modeBefore] = await q('SELECT StoreMode, StoreModeUntil, ShopStatus FROM AdminShopToggleSettings LIMIT 1');
    try {
        // ---- columns from the migration
        const cols = await q(`SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
            AND ((TABLE_NAME = 'OrderItems' AND COLUMN_NAME IN ('DealNote','DealSaving'))
              OR (TABLE_NAME = 'Rewards' AND COLUMN_NAME IN ('Period','MinOrderValue','StartDate','EndDate'))
              OR (TABLE_NAME = 'UserRewards' AND COLUMN_NAME = 'PeriodKey'))`);
        check('migration: new columns exist', cols.length === 7, cols.length);

        // ---- buy more, save more on an order line
        const d1 = dealFor({ AppliedRule: 'Buy 2 Bundle (1 pairs @ ₹77 + 0 @ ₹40)', OfferPrice: 40, Quantity: 2, LineTotal: 77 });
        check('deal: buy-2 saving is recorded', d1.DealNote && d1.DealSaving === 3, JSON.stringify(d1));
        const d2 = dealFor({ AppliedRule: 'Flash Sale', OfferPrice: 40, Quantity: 2, LineTotal: 70 });
        const d3 = dealFor({ AppliedRule: 'Buy More Slab (3+ @ ₹40.00/unit)', OfferPrice: 40, Quantity: 3, LineTotal: 120 });
        check('deal: other prices and no-saving deals are not recorded', !d2.DealNote && !d3.DealNote);

        // ---- milestone periods (India time)
        const w = Milestones.periodWindow('week', new Date('2026-12-02T20:00:00Z')); // Thu 3 Dec 01:30 IST
        check('period: week runs Monday to Monday in India time', w.key === '2026-W49' && w.start.toISOString() === '2026-11-29T18:30:00.000Z', `${w.key} ${w.start.toISOString()}`);
        const m = Milestones.periodWindow('month', new Date('2026-11-30T19:00:00Z')); // 1 Dec 00:30 IST
        check('period: month follows India time (00:30 on 1 Dec is December)', m.key === '2026-12', m.key);
        check('milestone goal text', Milestones.goalText({ TriggerValue: 5, MinOrderValue: 199, Period: 'month' }) === '5 orders of ₹199+ this month');

        // ---- admin: create a monthly milestone with a minimum order value
        let r = await call('POST', '/rewards/admin/create', ADMIN, { RewardName: `TEST monthly ${stamp}`, TriggerValue: 2, RewardValue: 15, Period: 'month', MinOrderValue: 100, Status: 1 });
        if (r.status === 404) r = await call('POST', '/rewards/create', ADMIN, { RewardName: `TEST monthly ${stamp}`, TriggerValue: 2, RewardValue: 15, Period: 'month', MinOrderValue: 100, Status: 1 });
        const [rw] = await q('SELECT * FROM Rewards WHERE RewardName = ?', [`TEST monthly ${stamp}`]);
        if (rw) created.rewards.push(rw.RewardID);
        check('milestone: monthly milestone saved with its settings', r.json && r.json.Status === 1 && rw && rw.Period === 'month' && Number(rw.MinOrderValue) === 100, r.json && r.json.Message);
        r = await call('POST', '/rewards/admin/create', ADMIN, { RewardName: 'x', TriggerValue: 2, RewardValue: 15, Period: 'fortnight' });
        if (r.status === 404) r = await call('POST', '/rewards/create', ADMIN, { RewardName: 'x', TriggerValue: 2, RewardValue: 15, Period: 'fortnight' });
        check('milestone: unknown period refused', r.status === 400);

        // ---- paying: 2 delivered orders of ₹100+ this month → paid once this month
        const u = await q('INSERT INTO Users SET ?', [{ FirstName: 'TestMilestone', LastName: 'Month', MobileNumber: `6001${String(stamp).padStart(5, '0')}1`, FCMToken: null, WalletAmount: 0, CreatedAt: new Date() }]);
        created.users.push(u.insertId);
        const now = new Date();
        const order = (sub, when) => q('INSERT INTO Orders SET ?', [{ UserID: u.insertId, OrderStatus: 1, SubTotal: sub, GrandTotal: sub, Delivered_Cancelled_datetime: utc(when), CreatedAt: utc(when) }]);
        await order(150, now);
        await order(50, now); // below the minimum: does not count
        let paid = await Milestones.awardForUser(u.insertId, now);
        check('milestone: small orders do not count (1 of 2)', !paid.some((p) => p.RewardID === rw.RewardID));
        await order(120, now);
        paid = await Milestones.awardForUser(u.insertId, now);
        const again = await Milestones.awardForUser(u.insertId, now);
        const [wallet] = await q('SELECT WalletAmount FROM Users WHERE UserID = ?', [u.insertId]);
        check('milestone: paid when reached, once per month', paid.some((p) => p.RewardID === rw.RewardID) && !again.some((p) => p.RewardID === rw.RewardID) && Number(wallet.WalletAmount) >= 15, `wallet ${wallet.WalletAmount}`);
        const next = new Date(now.getTime() + 40 * 86400000);
        const nextMonth = await Milestones.countFor(u.insertId, rw, next);
        check('milestone: a new month starts from zero', nextMonth.count === 0 && nextMonth.periodKey !== Milestones.periodWindow('month', now).key);

        // ---- store: close for a while, then back to the timings
        r = await call('PUT', '/admintiming/store-mode', ADMIN, { Mode: 'CLOSED', Minutes: 120 });
        const until = r.json && r.json.State && new Date(r.json.State.modeUntil);
        check('store: close for 2 hours', r.json && r.json.Status === 1 && r.json.State.isOpen === false && until && Math.abs(until - Date.now() - 7200000) < 60000, r.json && r.json.Message);
        r = await call('PUT', '/admintiming/store-mode', ADMIN, { Mode: 'CLOSED', Minutes: 2 });
        check('store: too short a closure refused', r.status === 400);
        await call('PUT', '/admintiming/store-mode', ADMIN, { Mode: 'AUTO' });

        // ---- planned closures
        const start = new Date(Date.now() + 2 * 86400000);
        r = await call('POST', '/admintiming/closures', ADMIN, { StartAt: istInput(start), EndAt: istInput(new Date(start.getTime() + 2 * 86400000)), Reason: 'TEST holiday' });
        if (r.json && r.json.ClosureID) created.closures.push(r.json.ClosureID);
        check('closure: planned closure saved', r.json && r.json.Status === 1 && r.json.State.closures.some((c) => c.Reason === 'TEST holiday'), r.json && r.json.Message);
        r = await call('POST', '/admintiming/closures', ADMIN, { StartAt: istInput(start), EndAt: istInput(start), Reason: 'bad' });
        check('closure: end before start refused', r.status === 400);
        const slots = await call('GET', '/orders/delivery-slots');
        const inside = ((slots.json && slots.json.Days) || []).flatMap((d) => d.Slots).filter((s) => {
            const t = new Date(s.Start.replace(' ', 'T') + 'Z');
            return t >= start && t < new Date(start.getTime() + 2 * 86400000);
        });
        check('closure: no delivery slots during the closure', slots.json && inside.length === 0, `${inside.length} inside`);

        const nowClosure = await call('POST', '/admintiming/closures', ADMIN, { StartAt: istInput(new Date(Date.now() - 60000)), EndAt: istInput(new Date(Date.now() + 3600000)), Reason: 'TEST now' });
        if (nowClosure.json && nowClosure.json.ClosureID) created.closures.push(nowClosure.json.ClosureID);
        const timing = await call('GET', '/orders/checktiming');
        check('closure: store is closed now and customers see the reason', timing.json && timing.json.status === 0 && /TEST now/.test(timing.json.message), JSON.stringify(timing.json).slice(0, 120));
        r = await call('DELETE', `/admintiming/closures/${nowClosure.json.ClosureID}`, ADMIN);
        check('closure: removing it reopens the store', r.json && r.json.Status === 1 && !(r.json.State.closure));
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (created.closures.length) await q('DELETE FROM StoreClosures WHERE ClosureID IN (?)', [created.closures]).catch(() => {});
        if (modeBefore) await q('UPDATE AdminShopToggleSettings SET StoreMode = ?, StoreModeUntil = ?, ShopStatus = ?', [modeBefore.StoreMode, modeBefore.StoreModeUntil, modeBefore.ShopStatus]).catch(() => {});
        if (created.users.length) {
            await q('DELETE FROM UserRewards WHERE UserID IN (?)', [created.users]).catch(() => {});
            await q('DELETE FROM Wallets WHERE UserID IN (?)', [created.users]).catch(() => {});
            await q('DELETE FROM UserNotifications WHERE UserID IN (?)', [created.users]).catch(() => {});
            await q('DELETE FROM Orders WHERE UserID IN (?)', [created.users]).catch(() => {});
            await q('DELETE FROM Users WHERE UserID IN (?)', [created.users]).catch(() => {});
        }
        if (created.rewards.length) await q('DELETE FROM Rewards WHERE RewardID IN (?)', [created.rewards]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
