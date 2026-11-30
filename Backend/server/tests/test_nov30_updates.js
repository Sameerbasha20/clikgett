// Nov 30 updates: photo orders Current/Past, referral + welcome-offer product restrictions,
// India-time ETA notes, placed time on the admin order detail.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_nov30_updates.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');
const PricingEngine = require('../services/PricingEngine');
const WelcomeOffer = require('../services/WelcomeOffer');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
require('./testDatabaseGuard')();
const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const call = async (method, path, token, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
};
const OPEN = ['PENDING', 'UNDER_REVIEW', 'PROPOSAL_DRAFT', 'AWAITING_CUSTOMER_CONFIRMATION'];

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `token ${jwt.sign({ AdminID: admin.AdminID }, process.env.SECRET_KEY, { expiresIn: 600 })}`;
    let product = null;
    try {
        // ---- photo orders: Current / Past
        const cur = await call('GET', '/admin/photo-orders/list?group=current&limit=100', ADMIN);
        const past = await call('GET', '/admin/photo-orders/list?group=past&limit=100', ADMIN);
        const all = await call('GET', '/admin/photo-orders/list?limit=1', ADMIN);
        check('photo orders: current holds only open requests', cur.json && cur.json.Status === 1 && cur.json.Requests.every((r) => OPEN.includes(r.RequestStatus)), `${cur.json && cur.json.Total}`);
        check('photo orders: past holds only finished requests', past.json && past.json.Status === 1 && past.json.Requests.every((r) => !OPEN.includes(r.RequestStatus)), `${past.json && past.json.Total}`);
        check('photo orders: tab counts add up', cur.json && cur.json.Counts && cur.json.Counts.Current === cur.json.Total && cur.json.Counts.Past === past.json.Total
            && cur.json.Total + past.json.Total === all.json.Total, JSON.stringify(cur.json && cur.json.Counts));
        const pastCancelled = await call('GET', '/admin/photo-orders/list?group=past&status=CANCELLED&limit=100', ADMIN);
        check('photo orders: status filter inside a tab', pastCancelled.json && pastCancelled.json.Requests.every((r) => r.RequestStatus === 'CANCELLED'));

        // ---- restrictions: the two new switches save and read back
        [product] = await q(`SELECT P.ProductID, P.CategoryID, V.VariantID, V.OfferPrice FROM Products P JOIN ProductVariants V ON V.ProductID = P.ProductID
                              WHERE P.Status = 1 AND V.status = 1 AND V.AvailableQty > 0 AND V.OfferPrice > 0
                                AND NOT EXISTS (SELECT 1 FROM product_restrictions pr WHERE pr.ProductID = P.ProductID) LIMIT 1`);
        let r = await call('POST', '/restrictions/save-product-restrictions', ADMIN, { ProductID: product.ProductID, restrictions: { no_referral: true, no_welcome_offer: 1 } });
        const rows = await q("SELECT RestrictionType, Status FROM product_restrictions WHERE ProductID = ? AND RestrictionType IN ('no_referral','no_welcome_offer')", [product.ProductID]);
        check('restrictions: referral and welcome-offer switches save', r.json && r.json.Status === 1 && rows.length === 2 && rows.every((x) => Number(x.Status) === 1), JSON.stringify(rows));

        // ---- pricing marks the item so the bill and referral leave it out
        const calc = await PricingEngine.calculateCart([{ ProductID: product.ProductID, VariantID: product.VariantID, Quantity: 1, CategoryID: product.CategoryID, OfferPrice: product.OfferPrice, Price: product.OfferPrice, AvailableQty: 5 }], null, null, null);
        const item = (calc.Items || [])[0] || {};
        check('pricing: restricted item is excluded from welcome offer and referral', item.IsWelcomeExcluded === true && item.IsReferralExcluded === true, JSON.stringify({ w: item.IsWelcomeExcluded, r: item.IsReferralExcluded }));

        await call('POST', '/restrictions/save-product-restrictions', ADMIN, { ProductID: product.ProductID, restrictions: { no_referral: false, no_welcome_offer: false } });
        const calc2 = await PricingEngine.calculateCart([{ ProductID: product.ProductID, VariantID: product.VariantID, Quantity: 1, CategoryID: product.CategoryID, OfferPrice: product.OfferPrice, Price: product.OfferPrice, AvailableQty: 5 }], null, null, null);
        const item2 = (calc2.Items || [])[0] || {};
        check('restrictions: switching off clears them', item2.IsWelcomeExcluded === false && item2.IsReferralExcluded === false);

        // ---- welcome offer works on the base it is given (bill passes the base minus restricted items)
        const w0 = await WelcomeOffer.forBill(null, 0);
        check('welcome offer: nothing eligible gives no discount', w0.Discount === 0);

        // ---- admin order detail sends the real placed time
        // Stored times are UTC without a zone: read them as text and add Z (this PC may not be on UTC).
        const [ord] = await q("SELECT OrderID, DATE_FORMAT(CreatedAt, '%Y-%m-%dT%H:%i:%sZ') AS CreatedAt FROM Orders ORDER BY OrderID DESC LIMIT 1");
        r = await call('GET', `/adminorders/orderdetail?OrderID=${ord.OrderID}`, ADMIN);
        const o = r.json && (r.json.Order || r.json.order || r.json.Orders || r.json.MyOrder || r.json);
        const placed = o && (o.PlacedAt || (o.Order && o.Order.PlacedAt));
        check('order detail: PlacedAt is the real stored time', placed && Math.abs(new Date(placed) - new Date(ord.CreatedAt)) < 1000, `${placed} vs ${new Date(ord.CreatedAt).toISOString()}`);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (product) await q("DELETE FROM product_restrictions WHERE ProductID = ? AND RestrictionType IN ('no_referral','no_welcome_offer')", [product.ProductID]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
