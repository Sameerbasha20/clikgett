// Old admin screens (Nov 2026 review): pack edit drawer, category icon update, coupon dates,
// dashboard stock card.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_old_admin_screens.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const moment = require('moment');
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
// test image bytes (only the type and size are checked on upload)
const PNG = 'data:image/png;base64,' + Buffer.alloc(400, 7).toString('base64');

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `token ${sign({ AdminID: admin.AdminID })}`;
    const [sub] = await q('SELECT SubCategoryID, CategoryID FROM SubCategories WHERE Status = 1 LIMIT 1');
    const createdProducts = [];
    const createdCoupons = [];
    let category = null;

    try {
        // ---------- pack (variant) drawer
        await call('POST', '/adminproducts/addproduct', ADMIN, {
            Type: 1, ProductName: `TEST OLD SCREENS ${Date.now()}`, SubCategoryID: sub.SubCategoryID, CategoryID: sub.CategoryID, Description: 'test',
            ProductVariants: [{ metrictype: 'gms', metricvalue: '100', Price: 50, OfferPrice: 45, AvailableQty: 3, ExpiryDate: moment().add(30, 'days').format('YYYY-MM-DD') }],
        });
        const [prod] = await q("SELECT ProductID FROM Products WHERE ProductName LIKE 'TEST OLD SCREENS %' ORDER BY ProductID DESC LIMIT 1");
        createdProducts.push(prod.ProductID);
        let [v] = await q('SELECT * FROM ProductVariants WHERE ProductID = ?', [prod.ProductID]);
        const put = (body) => call('PUT', `/adminproducts/updateproductvariant/${v.VariantID}`, ADMIN, body);
        const reload = async () => { [v] = await q('SELECT * FROM ProductVariants WHERE VariantID = ?', [v.VariantID]); };

        let r = await put({ status: 0 });
        await reload();
        check('pack: status Inactive saves', r.json && r.json.Status === 1 && v.status === 0, `${v.status}`);
        await put({ status: 1 });
        await reload();
        check('pack: status Active saves', v.status === 1);
        r = await put({ Price: 40, OfferPrice: 45 });
        check('pack: offer above price refused', r.status === 400, r.json && r.json.Message);
        r = await put({ OfferPrice: 60 });
        check('pack: offer above saved price refused', r.status === 400);
        await put({ ClearExpiry: true });
        await reload();
        check('pack: expiry can be cleared', v.ExpiryDate === null, `${v.ExpiryDate}`);
        await put({ Buy2Price: 80 });
        await reload();
        const hadBuy2 = Number(v.Buy2Price) === 80;
        await put({ Buy2Price: '' });
        await reload();
        check('pack: Buy 2 price can be removed', hadBuy2 && v.Buy2Price === null, `${v.Buy2Price}`);
        await put({ AvailableQty: 4 });
        await reload();
        check('pack: unrelated save keeps status and Buy 2', v.status === 1 && v.Buy2Price === null && v.AvailableQty === 4);
        await put({ maxQty: 3 });
        await reload();
        const hadMax = v.maxQty === 3;
        await put({ maxQty: '' });
        await reload();
        check('pack: max per order can be set back to no limit', hadMax && v.maxQty === null, `${v.maxQty}`);
        r = await call('POST', '/adminproducts/addvariant', ADMIN, { ProductID: prod.ProductID, metrictype: 'gms', metricvalue: '200', Price: 30, OfferPrice: 35, AvailableQty: 1 });
        check('add pack: offer above price refused', r.status === 400);
        r = await call('POST', '/adminproducts/addvariant', ADMIN, { ProductID: prod.ProductID, metrictype: 'gms', metricvalue: '250', Price: 30, OfferPrice: 28, AvailableQty: 1 });
        const [v250] = await q("SELECT * FROM ProductVariants WHERE ProductID = ? AND metricvalue = '250'", [prod.ProductID]);
        check('add pack: max per order optional', r.json && r.json.Status === 1 && v250 && v250.maxQty === null, r.json && r.json.Message);
        const detail = (await call('GET', `/adminproducts/productdetail/${prod.ProductID}`, ADMIN)).json;
        const dv = detail && detail.Products && (detail.Products.ProductVariants || []).find((x) => x.VariantID === v.VariantID);
        check('product details returns ShelfLife field', dv && 'ShelfLife' in dv);

        // ---------- dashboard stock card
        const dash = (await call('GET', '/adminorders/dashboard', ADMIN)).json;
        const lows = (dash && dash.LowStock) || [];
        check('dashboard: running low shows how many are left, fewest first',
            lows.length > 0 && lows.every((x, i) => typeof x.AvailableQty === 'number' && (i === 0 || lows[i - 1].AvailableQty <= x.AvailableQty)), lows.slice(0, 3).map((x) => x.AvailableQty).join(','));
        check('dashboard: running low has no out-of-stock packs', dash && dash.LowStock.every((x) => x.AvailableQty > 0 && x.AvailableQty <= dash.StockCounts.LowThreshold));
        check('dashboard: out of stock list and counts', dash && Array.isArray(dash.OutOfStock) && dash.OutOfStock.every((x) => x.AvailableQty <= 0)
            && dash.StockCounts.RunningLow >= dash.LowStock.length && dash.StockCounts.OutOfStock >= dash.OutOfStock.length, JSON.stringify(dash && dash.StockCounts));

        // ---------- category icon update
        [category] = await q('SELECT CategoryID, ImageUrl FROM Categories WHERE Status = 1 LIMIT 1');
        r = await call('PUT', `/categories/updatecategory/${category.CategoryID}`, ADMIN, { ImageUrl: PNG });
        const [cat2] = await q('SELECT ImageUrl FROM Categories WHERE CategoryID = ?', [category.CategoryID]);
        check('category: new icon saved before the reply', r.json && r.json.Status === 1 && cat2.ImageUrl !== category.ImageUrl && /\.png$/.test(cat2.ImageUrl), `${r.json && r.json.Message} ${cat2.ImageUrl}`);
        r = await call('PUT', `/categories/updatecategory/${category.CategoryID}`, ADMIN, { ImageUrl: 'data:image/gif;base64,AAAA' });
        check('category: unsupported icon refused with a message', r.status === 400 && /PNG|JPG/.test(r.json && r.json.Message), r.json && r.json.Message);

        // ---------- coupons
        const code = `TST${Date.now() % 100000}`;
        r = await call('POST', '/promocodes/admin/add', ADMIN, { PromoCode: code, Description: 'test', StartDate: '2026-12-10', EndDate: '2026-12-01', Type: 2, OfferValue: 20, MaxDiscount: 20, MinOrderValue: 100, Is_Secret: 1, Status: 1 });
        check('coupon: end before start refused on add', r.json && r.json.status === 0 && /before/.test(r.json.Message), r.json && r.json.Message);
        r = await call('POST', '/promocodes/admin/add', ADMIN, { PromoCode: code, Description: 'test', StartDate: '2026-12-01', EndDate: '2026-12-10', Type: 2, OfferValue: 20, MaxDiscount: 20, MinOrderValue: 100, Is_Secret: 1, Status: 2 });
        const [cp] = await q('SELECT PromoCodeID FROM PromoCodes WHERE PromoCode = ?', [code]);
        if (cp) createdCoupons.push(cp.PromoCodeID);
        check('coupon: valid coupon added', r.json && r.json.status === 1 && !!cp, r.json && r.json.Message);
        if (cp) {
            r = await call('PUT', `/promocodes/admin/update/${cp.PromoCodeID}`, ADMIN, { StartDate: '2026-12-05', EndDate: '2026-12-02' });
            check('coupon: end before start refused on edit', r.json && r.json.status === 0, r.json && r.json.Message);
            r = await call('PUT', `/promocodes/admin/update/${cp.PromoCodeID}`, ADMIN, { OfferValue: 0 });
            check('coupon: zero discount refused', r.json && r.json.status === 0, r.json && r.json.Message);
        }
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (category) await q('UPDATE Categories SET ImageUrl = ? WHERE CategoryID = ?', [category.ImageUrl, category.CategoryID]);
        if (createdProducts.length) {
            await q('DELETE FROM ProductVariants WHERE ProductID IN (?)', [createdProducts]).catch(() => {});
            await q('DELETE FROM Products WHERE ProductID IN (?)', [createdProducts]).catch(() => {});
        }
        if (createdCoupons.length) await q('DELETE FROM PromoCodes WHERE PromoCodeID IN (?)', [createdCoupons]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
