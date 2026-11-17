// Version 2: Max Saver packs (buy-more tiers / "buy 2" price) are limited only by stock;
// other packs keep the admin's per-order maximum (maxQty), now checked by the server too.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_max_saver_limits.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
require('./testDatabaseGuard')();

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const sign = (p) => jwt.sign(p, process.env.SECRET_KEY, { expiresIn: 600 });
const call = async (method, path, token, body) => {
    const r = await fetch(BASE + path, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* ignore */ }
    return { status: r.status, json };
};
const results = [];
const check = (name, ok, detail = '') => {
    results.push(ok);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
};
const NEAR = { Latitude: 15.8281, Longitude: 78.0373 };

(async () => {
    const [user] = await q("SELECT UserID FROM Users WHERE MobileNumber = '9999999999' LIMIT 1");
    const CUSTOMER = `bearer ${sign({ UserID: user.UserID })}`;
    const [variant] = await q(
        `SELECT V.ProductID, V.VariantID, V.OfferPrice, V.AvailableQty, V.maxQty, V.Buy2Price FROM ProductVariants V
           JOIN Products P ON P.ProductID = V.ProductID
          WHERE V.Status = 1 AND P.Status = 1 AND V.AvailableQty >= 20 AND V.OfferPrice BETWEEN 30 AND 150
            AND (V.Buy2Price IS NULL OR V.Buy2Price = 0)
            AND V.ProductID NOT IN (SELECT ProductID FROM buy_more_config)
            AND V.ProductID NOT IN (SELECT ProductID FROM product_unlocks WHERE Status = 1)
            AND V.ProductID NOT IN (SELECT ProductID FROM SaleItems)
          ORDER BY V.VariantID LIMIT 1`);
    const parkedCarts = (await q('SELECT CartID FROM Carts WHERE UserID = ? AND isOrderLinked = 1', [user.UserID])).map((c) => c.CartID);
    if (parkedCarts.length) await q('UPDATE Carts SET isOrderLinked = 9 WHERE CartID IN (?)', [parkedCarts]);
    let tierId = null;
    const cleanCart = async () => {
        const carts = await q('SELECT CartID FROM Carts WHERE UserID = ? AND isOrderLinked = 1', [user.UserID]);
        for (const c of carts) { await q('DELETE FROM CartItems WHERE CartID = ?', [c.CartID]); await q('DELETE FROM Carts WHERE CartID = ?', [c.CartID]); }
    };
    const add = (qty) => call('POST', '/carts/addcart', CUSTOMER, { ProductID: variant.ProductID, VariantID: variant.VariantID, Quantity: qty, Type: 1 });

    try {
        await q('UPDATE ProductVariants SET maxQty = 2 WHERE VariantID = ?', [variant.VariantID]);
        await cleanCart();

        // ---- Normal pack: per-order maximum 2
        let r = await add(2);
        check('normal pack: up to maxQty can be added', r.json && r.json.Status === 1, r.json && r.json.Message);
        r = await add(3);
        check('normal pack: more than maxQty is refused by the server', r.json && r.json.Status === 0 && /up to 2/.test(r.json.Message || ''), r.json && r.json.Message);

        // A cart that somehow holds more than maxQty cannot be ordered
        await q('UPDATE CartItems CI JOIN Carts C ON C.CartID = CI.CartID SET CI.Quantity = 4 WHERE C.UserID = ? AND C.isOrderLinked = 1 AND CI.VariantID = ?', [user.UserID, variant.VariantID]);
        let bill = (await call('POST', '/carts/bill', CUSTOMER, NEAR)).json.Bill;
        check('bill reports the over-limit line', bill.LimitIssues && bill.LimitIssues.length === 1 && bill.LimitIssues[0].MaxQty === 2, JSON.stringify(bill.LimitIssues));
        r = await call('POST', '/orders/createorder', CUSTOMER, { ...NEAR, Address: 'TEST ORDER - max saver test', PaymentMethod: 'COD' });
        check('order with more than maxQty is refused', r.json && r.json.Status === 0 && /up to 2 at a time/.test(r.json.Message || ''), r.json && r.json.Message);

        // ---- Same pack becomes Max Saver (buy-more tier): only stock limits
        const t = await q('INSERT INTO buy_more_config (ProductID, VariantID, MinQuantity, MaxQuantity, Price, Status) VALUES (?, ?, 3, NULL, ?, 1)',
            [variant.ProductID, variant.VariantID, Math.max(1, parseFloat(variant.OfferPrice) - 2)]);
        tierId = t.insertId;
        r = await add(6);
        check('Max Saver pack: more than maxQty can be added', r.json && r.json.Status === 1, r.json && r.json.Message);
        bill = (await call('POST', '/carts/bill', CUSTOMER, NEAR)).json.Bill;
        check('Max Saver pack: no limit issue in the bill', bill.LimitIssues && bill.LimitIssues.length === 0, JSON.stringify(bill.LimitIssues));
        r = await add(variant.AvailableQty + 1);
        check('Max Saver pack: still limited by stock', r.json && r.json.Status === 0 && /limited Quantity/.test(r.json.Message || ''), r.json && r.json.Message);

        // Product lists tell the app which packs are Max Saver
        const detail = await call('GET', `/products/detail/${variant.ProductID}`, CUSTOMER);
        const text = JSON.stringify(detail.json || {});
        check('product data marks the pack as Max Saver', text.includes(`"VariantID":${variant.VariantID}`) && /"IsMaxSaver":1/.test(text), `HTTP ${detail.status}`);
    } finally {
        if (tierId) await q('DELETE FROM buy_more_config WHERE ID = ?', [tierId]);
        await q('UPDATE ProductVariants SET maxQty = ?, AvailableQty = ? WHERE VariantID = ?', [variant.maxQty, variant.AvailableQty, variant.VariantID]);
        await cleanCart();
        if (parkedCarts.length) await q('UPDATE Carts SET isOrderLinked = 1 WHERE CartID IN (?)', [parkedCarts]);
    }
    const failed = results.filter((x) => !x).length;
    console.log(`\n${results.length - failed}/${results.length} passed against ${BASE}`);
    process.exit(failed ? 1 : 0);
})().catch((err) => {
    console.error('FAIL  unexpected error', err);
    process.exit(1);
});
