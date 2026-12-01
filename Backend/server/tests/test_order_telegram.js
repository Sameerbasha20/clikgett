// Telegram new-order alert text (nothing is sent to Telegram).
//   node server/tests/test_order_telegram.js
require('dotenv').config();
const pool = require('../utils/db');
const CommonController = require('../controllers/CommonController');
require('./testDatabaseGuard')();

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };

(async () => {
    const stamp = Date.now() % 100000;
    let userId = null;
    let orderId = null;
    try {
        const u = await q('INSERT INTO Users SET ?', [{ FirstName: 'Ravi', LastName: 'Testcustomer', MobileNumber: `6004${String(stamp).padStart(5, '0')}1`, FCMToken: null, CreatedAt: new Date() }]);
        userId = u.insertId;
        const o = await q('INSERT INTO Orders SET ?', [{ UserID: userId, OrderStatus: 8, SubTotal: 450, GrandTotal: 482.5, PaymentMethod: 'COD', FlatNo: '12-3', Address: 'Main Road, Kurnool', LandMark: 'Bus stand', CreatedAt: new Date() }]);
        orderId = o.insertId;
        await q('INSERT INTO OrderItems SET ?', [{ OrderID: orderId, ProductID: 1, ProductName: 'Test Rice', Quantity: 2, Price: 100, OfferPrice: 90, metricvalue: '1', metrictype: 'kg' }]);

        const t = await CommonController.orderTelegramText(orderId);
        check('order number, customer, mobile', t.includes(`New order #${orderId}`) && t.includes('Customer: Ravi Testcustomer') && t.includes(`Mobile: 6004${String(stamp).padStart(5, '0')}1`), t.split('\n')[0]);
        check('amount with payment method', t.includes('Amount: Rs.482.50 (COD)'));
        check('address with landmark', t.includes('Address: 12-3, Main Road, Kurnool, near Bus stand'));
        check('items with pack size and quantity', t.includes('• Test Rice (1 kg) ×2'));

        const p = await CommonController.orderTelegramText('photo POR-TEST-1');
        check('photo order', p.includes('New photo order POR-TEST-1') && p.includes('to be priced'));

        const started = Date.now();
        await CommonController.sendTelegramForNewOrder(orderId, {});
        check('nothing sent and no wait when Telegram is not configured', Date.now() - started < 500);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (orderId) await q('DELETE FROM OrderItems WHERE OrderID = ?', [orderId]).catch(() => {});
        if (orderId) await q('DELETE FROM Orders WHERE OrderID = ?', [orderId]).catch(() => {});
        if (userId) await q('DELETE FROM Users WHERE UserID = ?', [userId]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
