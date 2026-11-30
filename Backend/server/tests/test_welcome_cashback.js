// Welcome offer as cashback (paid on delivery) and "welcome offer OR referral reward, not both".
// Test customers have no FCM token, so no real notification is sent.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_welcome_cashback.js
require('dotenv').config();
const pool = require('../utils/db');
const WelcomeOffer = require('../services/WelcomeOffer');
require('./testDatabaseGuard')();

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };

(async () => {
    const stamp = Date.now() % 100000;
    const users = [];
    const [cfgBefore] = await q('SELECT * FROM WelcomeOffer WHERE ID = 1');
    const [refBefore] = await q('SELECT IsEnabled FROM ReferralConfigurations WHERE ConfigID = 1');
    const addUser = async (n, fields = {}) => {
        const r = await q('INSERT INTO Users SET ?', [{ FirstName: `TestWelcome${n}`, LastName: 'Cashback', MobileNumber: `6002${String(stamp).padStart(5, '0')}${n}`, FCMToken: null, WalletAmount: 0, CreatedAt: new Date(), ...fields }]);
        users.push(r.insertId);
        return r.insertId;
    };
    try {
        await q("UPDATE WelcomeOffer SET Enabled = 1, MinOrderValue = 100, StepsJson = '[100,50,100]' WHERE ID = 1");
        await q('UPDATE ReferralConfigurations SET IsEnabled = 1 WHERE ConfigID = 1');

        // ---- a new customer (no referral)
        const plain = await addUser(1, { ReferredBy: 'NA' });
        let offer = await WelcomeOffer.forUser(plain);
        check('new customer sees the offer as cashback', offer.Active && offer.Type === 'cashback' && offer.NextCashback === 100 && offer.NextStep === 1);
        let bill = await WelcomeOffer.forBill(plain, 150);
        check('bill: ₹100 cashback, no discount', bill.Discount === 0 && bill.Cashback === 100 && bill.Step === 1 && bill.Offer.Applied === true, JSON.stringify(bill));
        bill = await WelcomeOffer.forBill(plain, 60);
        check('bill below the minimum: nothing yet, shows what is missing', bill.Cashback === 0 && bill.Offer.AmountNeeded === 40);

        // ---- paid on delivery, once
        const ord = await q('INSERT INTO Orders SET ?', [{ UserID: plain, OrderStatus: 8, SubTotal: 150, GrandTotal: 150, WelcomeCashback: 100, WelcomeStep: 1, CreatedAt: new Date() }]);
        let paid = await WelcomeOffer.payCashback(ord.insertId);
        check('not paid before delivery', paid === 0);
        await q('UPDATE Orders SET OrderStatus = 1 WHERE OrderID = ?', [ord.insertId]);
        paid = await WelcomeOffer.payCashback(ord.insertId);
        const again = await WelcomeOffer.payCashback(ord.insertId);
        const [u] = await q('SELECT WalletAmount FROM Users WHERE UserID = ?', [plain]);
        const [w] = await q('SELECT Amount, ContentType, Description FROM Wallets WHERE UserID = ? ORDER BY 1 DESC LIMIT 1', [plain]);
        check('paid on delivery, only once, into the wallet', paid === 100 && again === 0 && Number(u.WalletAmount) === 100 && w && Number(w.ContentType) === 9 && /1st order/.test(w.Description), `${paid} ${again} ${u.WalletAmount} ${w && w.Description}`);
        offer = await WelcomeOffer.forUser(plain);
        check('next order offers the 2nd step (₹50)', offer.Active && offer.NextStep === 2 && offer.NextCashback === 50);
        const stats = await WelcomeOffer.stats();
        check('admin totals count paid cashback', stats.TotalAmount >= 100);

        // ---- joined with a referral code: referral reward only
        const referrer = await addUser(2, { ReferredBy: 'NA', MyReferralCode: `TWREF${stamp}` });
        const referred = await addUser(3, { ReferredBy: `twref${stamp}` });
        offer = await WelcomeOffer.forUser(referred);
        bill = await WelcomeOffer.forBill(referred, 500);
        check('referred customer does not get the welcome offer', offer.Active === false && offer.NotForReferral === true && bill.Cashback === 0 && bill.Offer === null);
        const unknownCode = await addUser(4, { ReferredBy: 'NOSUCHCODE1' });
        offer = await WelcomeOffer.forUser(unknownCode);
        check('a code nobody has does not block the welcome offer', offer.Active === true);
        await q('UPDATE ReferralConfigurations SET IsEnabled = 0 WHERE ConfigID = 1');
        offer = await WelcomeOffer.forUser(referred);
        check('with refer & earn switched off, referred customers get the welcome offer', offer.Active === true);
        void referrer;
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (cfgBefore) await q('UPDATE WelcomeOffer SET Enabled = ?, MinOrderValue = ?, StepsJson = ?, Title = ? WHERE ID = 1', [cfgBefore.Enabled, cfgBefore.MinOrderValue, cfgBefore.StepsJson, cfgBefore.Title]).catch(() => {});
        if (refBefore) await q('UPDATE ReferralConfigurations SET IsEnabled = ? WHERE ConfigID = 1', [refBefore.IsEnabled]).catch(() => {});
        if (users.length) {
            await q('DELETE FROM Wallets WHERE UserID IN (?)', [users]).catch(() => {});
            await q('DELETE FROM UserNotifications WHERE UserID IN (?)', [users]).catch(() => {});
            await q('DELETE FROM Orders WHERE UserID IN (?)', [users]).catch(() => {});
            await q('DELETE FROM Users WHERE UserID IN (?)', [users]).catch(() => {});
        }
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
