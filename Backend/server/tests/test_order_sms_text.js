// Owner's new-order SMS text (no SMS is sent: only the message builder is called).
//   node server/tests/test_order_sms_text.js
require('dotenv').config();
const pool = require('../utils/db');
const CommonController = require('../controllers/CommonController');
require('./testDatabaseGuard')();

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const NEW_TEXT = 'New Order Alert! A new order #{order} has been placed on ClikGett. Customer: {customer}, Mobile: {mobile}, Order Amount: Rs.{amount}. Please check the Admin Dashboard.';

(async () => {
    const stamp = Date.now() % 100000;
    let userId = null;
    let orderId = null;
    try {
        const u = await q('INSERT INTO Users SET ?', [{ FirstName: 'Ravi', LastName: 'Testcustomer', MobileNumber: `6003${String(stamp).padStart(5, '0')}1`, FCMToken: null, CreatedAt: new Date() }]);
        userId = u.insertId;
        const o = await q('INSERT INTO Orders SET ?', [{ UserID: userId, OrderStatus: 8, SubTotal: 450, GrandTotal: 482.5, CreatedAt: new Date() }]);
        orderId = o.insertId;

        let m = await CommonController.orderAlertMessage(orderId, {});
        check('default: the registered BSN KIRANAM text, unchanged', m.templateId === '1777178711494080521' && m.sender === 'BSNKRM' && m.text.startsWith('BSN KIRANAM: Your order means a lot to us'));

        m = await CommonController.orderAlertMessage(orderId, { ORDER_SMS_TEMPLATE_ID: '1777178711494080521', ORDER_SMS_SENDER: 'BSNKRM', ORDER_SMS_TEXT: NEW_TEXT });
        const expected = `New Order Alert! A new order #${orderId} has been placed on ClikGett. Customer: Ravi Testcustomer, Mobile: 6003${String(stamp).padStart(5, '0')}1, Order Amount: Rs.482.50. Please check the Admin Dashboard.`;
        check('new template: order, customer, mobile and amount filled in', m.text === expected && m.sender === 'BSNKRM', m.text);

        await q("UPDATE Users SET FirstName = 'Venkata Subrahmanya Lakshmi Narasimha', LastName = 'Prasad' WHERE UserID = ?", [userId]);
        m = await CommonController.orderAlertMessage(orderId, { ORDER_SMS_TEMPLATE_ID: '1777178711494080521', ORDER_SMS_SENDER: 'BSNKRM', ORDER_SMS_TEXT: NEW_TEXT });
        const name = m.text.match(/Customer: (.*?), Mobile/)[1];
        check('a long name is cut to 30 characters (DLT variable limit)', name.length === 30, name);

        m = await CommonController.orderAlertMessage('photo POR-TEST-1', { ORDER_SMS_TEMPLATE_ID: '1777178711494080521', ORDER_SMS_SENDER: 'BSNKRM', ORDER_SMS_TEXT: NEW_TEXT });
        check('photo order: code as the order, amount "to be priced"', /order #POR-TEST-1 /.test(m.text) && /Rs\.to be priced\./.test(m.text), m.text);

        m = await CommonController.orderAlertMessage(orderId, { ORDER_SMS_TEMPLATE_ID: '12345', ORDER_SMS_TEXT: NEW_TEXT });
        check('a wrong template id falls back to the default text', m.templateId === '1777178711494080521' && m.text.startsWith('BSN KIRANAM'));
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (orderId) await q('DELETE FROM Orders WHERE OrderID = ?', [orderId]).catch(() => {});
        if (userId) await q('DELETE FROM Users WHERE UserID = ?', [userId]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
