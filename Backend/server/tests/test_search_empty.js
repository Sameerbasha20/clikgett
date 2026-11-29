// Calls the customer app makes in the background must never fail: the app shows a pop-up
// for any failure, and customers must not see errors.
// - The app re-runs the last search after a cart change; with no search text it calls
//   /products/search/ (a 404 showed as "Error").
// - After adding from the product page it loads /products/youmaylikeit (any answer other
//   than Status 1 showed "Could not reach the store").
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_search_empty.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const get = async (path, token) => {
    const r = await fetch(BASE + path, { headers: token ? { authorization: token } : {} });
    return { status: r.status, json: await r.json().catch(() => null) };
};

(async () => {
    try {
        for (const path of ['/products/search/', '/products/search']) {
            const r = await get(path);
            check(`${path} answers an empty list`, r.status === 200 && r.json && r.json.Status === 1 && Array.isArray(r.json.Products) && r.json.Products.length === 0, `${r.status} ${JSON.stringify(r.json)}`);
        }
        let r = await get('/products/search/rice');
        check('a real search still works', r.json && r.json.Status === 1 && Array.isArray(r.json.Products));

        r = await get('/products/youmaylikeit');
        check('you may like: guest gets an empty list', r.status === 200 && r.json && r.json.Status === 1 && Array.isArray(r.json.Products), JSON.stringify(r.json).slice(0, 80));
        const [buyer] = await q('SELECT O.UserID FROM Orders O JOIN OrderItems OI ON OI.OrderID = O.OrderID GROUP BY O.UserID ORDER BY COUNT(*) DESC LIMIT 1');
        if (buyer) {
            const token = `bearer ${jwt.sign({ UserID: buyer.UserID }, process.env.SECRET_KEY, { expiresIn: 600 })}`;
            r = await get('/products/youmaylikeit', token);
            const ok = r.status === 200 && r.json && r.json.Status === 1 && Array.isArray(r.json.Products);
            check('you may like: customer with orders gets products', ok && r.json.Products.length > 0 && r.json.Products.every((p) => p.ProductID), `${r.json && r.json.Products && r.json.Products.length} products`);
        }
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
