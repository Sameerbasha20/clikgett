// Who gets the welcome offer and coupons (services/Audience.js, services/CouponRules.js).
//   node server/tests/test_audience_targeting.js
require('dotenv').config();
const pool = require('../utils/db');
require('./testDatabaseGuard')();
const Audience = require('../services/Audience');
const CouponRules = require('../services/CouponRules');
const WelcomeOffer = require('../services/WelcomeOffer');

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const daysAgo = (n) => new Date(Date.now() - n * 86400000);

(async () => {
    const stamp = String(Date.now() % 100000).padStart(5, '0');
    const mobA = `6005${stamp}1`;
    const mobB = `6005${stamp}2`;
    const code = `AUDTEST${stamp}`;
    const users = [];
    const orders = [];
    let promoId = null;
    let welcomeBefore = null;
    try {
        // A: new today, no orders. B: joined 15 Jan 2025, one order 40 days ago.
        users.push((await q('INSERT INTO Users SET ?', [{ FirstName: 'Aud', LastName: 'New', MobileNumber: mobA, CreatedAt: new Date() }])).insertId);
        users.push((await q('INSERT INTO Users SET ?', [{ FirstName: 'Aud', LastName: 'Old', MobileNumber: mobB, CreatedAt: new Date('2025-01-15T06:00:00Z') }])).insertId);
        const [A, B] = users;
        orders.push((await q('INSERT INTO Orders SET ?', [{ UserID: B, OrderStatus: 1, SubTotal: 300, GrandTotal: 300, CreatedAt: daysAgo(40) }])).insertId);
        // A cancelled order does not count.
        orders.push((await q('INSERT INTO Orders SET ?', [{ UserID: A, OrderStatus: 4, SubTotal: 300, GrandTotal: 300, CreatedAt: new Date() }])).insertId);

        const fA = await Audience.facts(A);
        const fB = await Audience.facts(B);
        check('facts: order counts skip cancelled orders', fA.Orders === 0 && fB.Orders === 1, `A=${fA.Orders} B=${fB.Orders}`);
        check('all customers', Audience.test({}, fA) && Audience.test(null, fB));
        check('new customers only', Audience.test({ MaxOrders: 0 }, fA) && !Audience.test({ MaxOrders: 0 }, fB));
        check('ordered exactly once', !Audience.test({ MinOrders: 1, MaxOrders: 1 }, fA) && Audience.test({ MinOrders: 1, MaxOrders: 1 }, fB));
        check('signed up in January 2025', Audience.test({ SignupFrom: '2025-01-01', SignupTo: '2025-01-31' }, fB) && !Audience.test({ SignupFrom: '2025-01-01', SignupTo: '2025-01-31' }, fA));
        check('chosen mobile numbers', Audience.test({ Mobiles: [mobA] }, fA) && !Audience.test({ Mobiles: [mobA] }, fB));
        check('no order in 30 days (and never ordered)', Audience.test({ InactiveDays: 30 }, fB) && Audience.test({ InactiveDays: 30 }, fA) && !Audience.test({ InactiveDays: 60 }, fB));
        check('rules combine (all must match)', !Audience.test({ MaxOrders: 0, SignupFrom: '2025-01-01', SignupTo: '2025-01-31' }, fA));

        check('normalize: bad mobile refused', !!Audience.normalize({ Mobiles: '12345' }).error);
        check('normalize: from after to refused', !!Audience.normalize({ SignupFrom: '2025-02-01', SignupTo: '2025-01-01' }).error);
        const n = Audience.normalize({ Mobiles: '+91 98765 43210, 9876543210', MinOrders: '1', MaxOrders: '', InactiveDays: '0' });
        check('normalize: cleans and drops empty rules', JSON.stringify(n.audience) === JSON.stringify({ Mobiles: ['9876543210'], MinOrders: 1 }), JSON.stringify(n.audience));
        check('describe', Audience.describe({ MinOrders: 1, MaxOrders: 1 }) === 'Exactly 1 order' && Audience.describe(null) === 'All customers');

        // Coupon for new customers, once each, 2 uses in total.
        promoId = (await q('INSERT INTO PromoCodes SET ?', [{
            PromoCode: code, Description: 'test', Type: 2, OfferValue: 50, MaxDiscount: 50, MinOrderValue: 0, Status: 1, Is_Secret: 0,
            AudienceJson: JSON.stringify({ MaxOrders: 0 }), MaxUsesPerUser: 1, MaxUsesTotal: 2,
        }])).insertId;
        let [promo] = await q('SELECT * FROM PromoCodes WHERE PromoCodeID = ?', [promoId]);
        check('coupon: new customer can use it', (await CouponRules.whyNot(promo, A)) === null);
        const notB = await CouponRules.whyNot(promo, B);
        check('coupon: refused outside the audience, friendly message', /isn't available on your account/.test(notB || ''), notB);
        check('coupon: hidden from lists outside the audience', (await CouponRules.forUser([promo], B)).length === 0 && (await CouponRules.forUser([promo], A)).length === 1);

        // A uses it once (order with the code) -> per-customer limit reached.
        orders.push((await q('INSERT INTO Orders SET ?', [{ UserID: A, OrderStatus: 8, SubTotal: 300, GrandTotal: 250, PromoCode: code, CreatedAt: new Date() }])).insertId);
        const usedA = await CouponRules.whyNot(promo, A);
        check('coupon: once per customer', /already used/.test(usedA || ''), usedA);

        // Anyone, total limit 2: two orders used it -> fully claimed.
        await q('UPDATE PromoCodes SET AudienceJson = NULL, MaxUsesPerUser = NULL WHERE PromoCodeID = ?', [promoId]);
        orders.push((await q('INSERT INTO Orders SET ?', [{ UserID: B, OrderStatus: 1, SubTotal: 300, GrandTotal: 250, PromoCode: code, CreatedAt: new Date() }])).insertId);
        [promo] = await q('SELECT * FROM PromoCodes WHERE PromoCodeID = ?', [promoId]);
        check('coupon: total limit', /fully claimed/.test((await CouponRules.whyNot(promo, A)) || ''));
        // A cancelled order gives the use back.
        await q('UPDATE Orders SET OrderStatus = 4 WHERE OrderID = ?', [orders[orders.length - 1]]);
        check('coupon: cancelled order gives the use back', (await CouponRules.whyNot(promo, B)) === null);

        const fa = CouponRules.fromAdmin({ Audience: { Mobiles: 'abc' } });
        check('coupon admin: bad audience refused', !!fa.error);
        const fb = CouponRules.fromAdmin({ Audience: {}, MaxUsesPerUser: '', MaxUsesTotal: '100' });
        check('coupon admin: empty = everyone, no limit', fb.values.AudienceJson === null && fb.values.MaxUsesPerUser === null && fb.values.MaxUsesTotal === 100);

        // Welcome offer for B's number only.
        [welcomeBefore] = await q('SELECT * FROM WelcomeOffer WHERE ID = 1');
        const err = await WelcomeOffer.save({ Enabled: true, Title: 'Test', MinOrderValue: 199, Steps: [100, 50], Audience: { Mobiles: [mobB] } });
        check('welcome: saves with an audience', err === null, err);
        const wA = await WelcomeOffer.forUser(A);
        const wB = await WelcomeOffer.forUser(B);
        check('welcome: outside the audience gets nothing', wA.Active === false && wA.NotInAudience === true);
        check('welcome: in the audience, step follows orders placed (2nd order)', wB.Active === true && wB.NextStep === 2 && wB.NextCashback === 50, `step ${wB.NextStep}`);
        check('welcome: customers never receive the audience', wB.Audience === undefined && wB.AudienceText === undefined && !JSON.stringify(wB).includes(mobB));
        await WelcomeOffer.save({ Enabled: true, Title: 'Test', MinOrderValue: 199, Steps: [100, 50] });
        const cfg = await WelcomeOffer.config();
        check('welcome: a save without Audience keeps it', cfg.Audience.Mobiles && cfg.Audience.Mobiles[0] === mobB);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (welcomeBefore) {
            await q('UPDATE WelcomeOffer SET Enabled = ?, Title = ?, MinOrderValue = ?, StepsJson = ?, AudienceJson = ? WHERE ID = 1',
                [welcomeBefore.Enabled, welcomeBefore.Title, welcomeBefore.MinOrderValue, welcomeBefore.StepsJson, welcomeBefore.AudienceJson]).catch(() => {});
        }
        if (promoId) await q('DELETE FROM PromoCodes WHERE PromoCodeID = ?', [promoId]).catch(() => {});
        for (const id of orders) await q('DELETE FROM Orders WHERE OrderID = ?', [id]).catch(() => {});
        for (const id of users) await q('DELETE FROM Users WHERE UserID = ?', [id]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
