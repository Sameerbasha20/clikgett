// Client list (Nov 2026): order editing keeps the delivery fee (#36), edit product prices in an order (#15),
// optional expiry + shelf life per pack (#12, #13), flash sale edit (#34).
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_order_edits_and_shelf_life.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const moment = require('moment');
const pool = require('../utils/db');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
require('./testDatabaseGuard')();

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const sign = (p) => jwt.sign(p, process.env.SECRET_KEY, { expiresIn: 600 });
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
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

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `token ${sign({ AdminID: admin.AdminID })}`;
    const [user] = await q("SELECT UserID, MobileNumber, WalletAmount FROM Users WHERE MobileNumber = '9999999999' LIMIT 1");
    const [variant] = await q(`SELECT pv.* FROM ProductVariants pv JOIN Products p ON p.ProductID = pv.ProductID
                               WHERE pv.status = 1 AND p.status = 1 AND pv.Price >= 50 ORDER BY pv.VariantID LIMIT 1`);
    const created = [];
    const createdVariants = [];
    const createdProducts = [];
    const createdSales = [];
    const walletNow = async () => money((await q('SELECT WalletAmount FROM Users WHERE UserID = ?', [user.UserID]))[0].WalletAmount);

    // Order: 2 lines (2 x A at 40, 1 x B at 60), delivery fee 25, tip 0.
    const makeOrder = async ({ method = 'COD', wallet = 0, deliver = 25 } = {}) => {
        const sub = 2 * 40 + 60;
        const grand = sub + deliver - wallet;
        const ins = await q(
            `INSERT INTO Orders (UserID, MobileNumber, SubTotal, GrandTotal, WalletAmount, DeliverCharges, PaymentMethod, PaymentStatus,
                                 PaymentTransactionID, OrderStatus, DeliveryBoyID, Address, Latitude, Longitude, Distance, ScheduleStatus, TotalItemQuantity, CreatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'NA', 8, 0, 'TEST ORDER - order edit test', 15.8281, 78.0373, 2, 'Immediate', 3, NOW())`,
            [user.UserID, user.MobileNumber, sub, grand, wallet, deliver, method, method === 'COD' ? 0 : 1]);
        const id = ins.insertId;
        created.push(id);
        const a = await q(`INSERT INTO OrderItems (OrderID, ProductID, VariantID, ProductName, Quantity, Price, OfferPrice, Type)
                           VALUES (?, ?, ?, 'TEST ITEM A', 2, 50, 40, 1)`, [id, variant.ProductID, variant.VariantID]);
        const b = await q(`INSERT INTO OrderItems (OrderID, ProductID, VariantID, ProductName, Quantity, Price, OfferPrice, Type)
                           VALUES (?, ?, ?, 'TEST ITEM B', 1, 70, 60, 1)`, [id, variant.ProductID, variant.VariantID]);
        return { id, a: a.insertId, b: b.insertId };
    };
    const orderRow = async (id) => (await q('SELECT * FROM Orders WHERE OrderID = ?', [id]))[0];

    try {
        // ---------- #36 removing an item keeps the delivery fee (COD)
        let o = await makeOrder();
        let pv = await call('POST', '/adminorders/edit-preview', ADMIN, { OrderID: o.id, OrderItemID: o.a, RemoveQuantity: 1 });
        check('preview: remove 1 x 40 on COD -> 165 to 125, fee 25',
            pv.json && pv.json.Status === 1 && pv.json.Preview.newGrandTotal === 125 && pv.json.Preview.deliveryFee === 25, JSON.stringify(pv.json && pv.json.Preview));
        let r = await call('POST', '/adminorders/remove-item', ADMIN, { OrderID: o.id, OrderItemID: o.a, quantity: 1, reason: 'Out of Stock', description: 'test', resolution: 'COD Adjustment' });
        let row = await orderRow(o.id);
        check('remove: succeeds', r.json && r.json.Status === 1, r.json && r.json.Message);
        check('remove: delivery fee unchanged (25)', money(row.DeliverCharges) === 25, row.DeliverCharges);
        check('remove: COD amount 165 -> 125, subtotal 140 -> 100', money(row.GrandTotal) === 125 && money(row.SubTotal) === 100, `${row.GrandTotal} / ${row.SubTotal}`);
        const [adj] = await q('SELECT * FROM order_adjustments WHERE OrderID = ? ORDER BY 1 DESC LIMIT 1', [o.id]);
        check('remove: adjustment recorded', adj && money(adj.DifferenceAmount) === -40, adj && adj.DifferenceAmount);

        // ---------- #15 price edit on COD: down and up
        r = await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.b, Price: 70, OfferPrice: 50, reason: 'pack price' });
        row = await orderRow(o.id);
        const [lineB] = await q('SELECT Price, OfferPrice FROM OrderItems WHERE OrderItemID = ?', [o.b]);
        check('price down (COD): saved, 125 -> 115, fee 25', r.json && r.json.Status === 1 && money(row.GrandTotal) === 115 && money(row.DeliverCharges) === 25 && money(lineB.OfferPrice) === 50,
            `${r.json && r.json.Message} ${row.GrandTotal}`);
        r = await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.b, Price: 80, OfferPrice: 75, reason: 'MRP corrected' });
        row = await orderRow(o.id);
        const [lineB2] = await q('SELECT Price, OfferPrice FROM OrderItems WHERE OrderItemID = ?', [o.b]);
        check('price up (COD): MRP 80 / selling 75, 115 -> 140', r.json && r.json.Status === 1 && money(row.GrandTotal) === 140 && money(lineB2.Price) === 80, `${row.GrandTotal}`);
        check('price: selling above MRP refused', (await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.b, Price: 60, OfferPrice: 75, reason: 'x' })).status === 400);
        check('price: reason required', (await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.b, Price: 80, OfferPrice: 70 })).status === 400);
        check('price: item from another order refused', (await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: 999999999, Price: 80, OfferPrice: 70, reason: 'x' })).status === 404);
        const [tl] = await q("SELECT Notes FROM OrderStatusTimeline WHERE OrderID = ? AND Notes LIKE 'Price changed%' ORDER BY 1 DESC LIMIT 1", [o.id]);
        check('price: timeline note written', !!tl, tl && tl.Notes.slice(0, 80));

        // ---------- prepaid: increase refused, decrease to ClikGett Cash
        o = await makeOrder({ method: 'ONLINE' });
        r = await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.b, Price: 70, OfferPrice: 65, reason: 'x' });
        check('prepaid: price increase refused', r.status === 400 && /only be lowered/.test(r.json && r.json.Message), r.json && r.json.Message);
        let w0 = await walletNow();
        r = await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.b, Price: 70, OfferPrice: 45, reason: 'x', resolution: 'Wallet Credit' });
        row = await orderRow(o.id);
        check('prepaid: lower price -> 15 back to ClikGett Cash, fee unchanged', r.json && r.json.Status === 1 && money(await walletNow() - w0) === 15 && money(row.GrandTotal) === 150 && money(row.DeliverCharges) === 25,
            `${row.GrandTotal} wallet +${money(await walletNow() - w0)}`);
        w0 = await walletNow();
        r = await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.a, Price: 50, OfferPrice: 30, reason: 'x', resolution: 'Pending Manual Refund' });
        row = await orderRow(o.id);
        check('prepaid: manual refund option -> no wallet credit, 150 -> 130', r.json && r.json.Status === 1 && money(await walletNow() - w0) === 0 && money(row.GrandTotal) === 130
            && r.json.Change.refundStatus === 'PENDING_MANUAL_REFUND', `${row.GrandTotal} ${r.json && r.json.Change && r.json.Change.refundStatus}`);

        // ---------- COD paid partly with ClikGett Cash: removing more than the cash part returns the wallet part
        o = await makeOrder({ wallet: 150 }); // grand = 140 + 25 - 150 = 15
        w0 = await walletNow();
        r = await call('POST', '/adminorders/remove-item', ADMIN, { OrderID: o.id, OrderItemID: o.b, quantity: 1, reason: 'Damaged', description: 'test', resolution: 'COD Adjustment' });
        row = await orderRow(o.id);
        check('wallet order: remove 60 -> collect 0, 45 back to ClikGett Cash, fee unchanged',
            r.json && r.json.Status === 1 && money(row.GrandTotal) === 0 && money(await walletNow() - w0) === 45 && money(row.WalletAmount) === 105 && money(row.DeliverCharges) === 25,
            `${row.GrandTotal} wallet +${money(await walletNow() - w0)} used ${row.WalletAmount}`);

        // ---------- final orders can't be edited
        await q('UPDATE Orders SET OrderStatus = 1 WHERE OrderID = ?', [o.id]);
        check('delivered order: price edit refused', (await call('POST', '/adminorders/edit-item-price', ADMIN, { OrderID: o.id, OrderItemID: o.a, Price: 50, OfferPrice: 35, reason: 'x' })).status === 400);

        // ---------- #12 / #13 optional expiry + shelf life
        const [sub] = await q('SELECT SubCategoryID, CategoryID FROM SubCategories WHERE status = 1 LIMIT 1');
        const past = moment().subtract(2, 'days').format('YYYY-MM-DD');
        const future = moment().add(90, 'days').format('YYYY-MM-DD');
        const prodBody = (variantExtra) => ({
            Type: 1, ProductName: `TEST SHELF ${Date.now()}`, SubCategoryID: sub.SubCategoryID, CategoryID: sub.CategoryID, Description: 'test',
            ProductVariants: [{ metrictype: 'gm', metricvalue: '100', Price: 20, OfferPrice: 18, AvailableQty: 0, ...variantExtra }],
        });
        r = await call('POST', '/adminproducts/addproduct', ADMIN, prodBody({ ExpiryDate: past }));
        check('new product: past expiry refused', r.status === 400, r.json && r.json.Message);
        r = await call('POST', '/adminproducts/addproduct', ADMIN, prodBody({}));
        const [p1] = await q("SELECT ProductID FROM Products WHERE ProductName LIKE 'TEST SHELF %' ORDER BY ProductID DESC LIMIT 1");
        if (p1) createdProducts.push(p1.ProductID);
        let [v1] = p1 ? await q('SELECT * FROM ProductVariants WHERE ProductID = ?', [p1.ProductID]) : [];
        check('new product: no expiry / no shelf life is fine (both optional)', r.json && r.json.Status === 1 && v1 && v1.ExpiryDate === null && v1.ShelfLife === null, r.json && r.json.Message);
        r = await call('POST', '/adminproducts/addproduct', ADMIN, { ...prodBody({ ExpiryDate: future, ShelfLife: ' 6 months ' }), ProductName: `TEST SHELF B ${Date.now()}` });
        const [p2] = await q("SELECT ProductID FROM Products WHERE ProductName LIKE 'TEST SHELF B %' ORDER BY ProductID DESC LIMIT 1");
        if (p2) createdProducts.push(p2.ProductID);
        const [v2] = p2 ? await q('SELECT * FROM ProductVariants WHERE ProductID = ?', [p2.ProductID]) : [];
        check('new product: expiry + shelf life saved', v2 && moment(v2.ExpiryDate).format('YYYY-MM-DD') === future && v2.ShelfLife === '6 months', v2 && `${v2.ExpiryDate} ${v2.ShelfLife}`);
        if (v1) {
            r = await call('POST', '/adminproducts/addvariant', ADMIN, { ProductID: p1.ProductID, metrictype: 'gm', metricvalue: '200', Price: 30, OfferPrice: 28, AvailableQty: 0, ShelfLife: '12 months' });
            const [v3] = await q("SELECT * FROM ProductVariants WHERE ProductID = ? AND metricvalue = '200'", [p1.ProductID]);
            check('add pack: shelf life saved without expiry', v3 && v3.ShelfLife === '12 months' && v3.ExpiryDate === null, v3 && v3.ShelfLife);
            r = await call('PUT', `/adminproducts/updateproductvariant/${v1.VariantID}`, ADMIN, { ShelfLife: '3 months' });
            [v1] = await q('SELECT * FROM ProductVariants WHERE VariantID = ?', [v1.VariantID]);
            check('edit pack: shelf life updated', v1.ShelfLife === '3 months', `${r.status} ${v1.ShelfLife}`);
            await call('PUT', `/adminproducts/updateproductvariant/${v1.VariantID}`, ADMIN, { AvailableQty: 0 });
            [v1] = await q('SELECT * FROM ProductVariants WHERE VariantID = ?', [v1.VariantID]);
            check('edit pack: shelf life kept when not sent', v1.ShelfLife === '3 months', v1.ShelfLife);
            await call('PUT', `/adminproducts/updateproductvariant/${v1.VariantID}`, ADMIN, { ShelfLife: '' });
            [v1] = await q('SELECT * FROM ProductVariants WHERE VariantID = ?', [v1.VariantID]);
            check('edit pack: empty shelf life clears it', v1.ShelfLife === null, v1.ShelfLife);
        }

        // ---------- #34 flash sale edit
        const start = moment().add(1, 'day').toISOString();
        const end = moment().add(2, 'days').toISOString();
        r = await call('POST', '/sales/create', ADMIN, { SaleName: 'TEST SALE edit', DiscountType: 'percentage', DiscountValue: 10, StartDate: start, EndDate: end,
            Items: [{ ProductID: variant.ProductID, MaxQtyPerOrder: 2 }] });
        const saleId = r.json && r.json.SaleID;
        if (saleId) createdSales.push(saleId);
        r = await call('POST', '/sales/update', ADMIN, { SaleID: saleId, SaleName: 'TEST SALE edited', DiscountType: 'flat', DiscountValue: 5,
            StartDate: start, EndDate: moment().add(3, 'days').toISOString(), Status: 1, Items: [{ ProductID: variant.ProductID, MaxQtyPerOrder: 4 }] });
        const details = (await call('GET', `/sales/details/${saleId}`, ADMIN)).json;
        check('flash sale: edit saves name, discount, end and limit',
            r.json && r.json.Status === 1 && details.Sale.SaleName === 'TEST SALE edited' && details.Sale.DiscountType === 'flat'
            && Number(details.Sale.DiscountValue) === 5 && details.Items.length === 1 && details.Items[0].MaxQtyPerOrder === 4, JSON.stringify(details && details.Sale && details.Sale.SaleName));
        check('flash sale: end before start refused on edit', (await call('POST', '/sales/update', ADMIN, { SaleID: saleId, StartDate: end, EndDate: start })).status === 400);
        check('flash sale: 150% refused on edit', (await call('POST', '/sales/update', ADMIN, { SaleID: saleId, DiscountType: 'percentage', DiscountValue: 150 })).status === 400);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (created.length) {
            for (const t of ['OrderStatusTimeline', 'OrderItems', 'order_adjustments', 'order_item_removals']) {
                await q(`DELETE FROM ${t} WHERE OrderID IN (?)`, [created]).catch(() => {});
            }
            await q('DELETE FROM Wallets WHERE ContentID IN (?) AND UserID = ?', [created, user.UserID]).catch(() => {});
            await q('DELETE FROM Orders WHERE OrderID IN (?)', [created]);
        }
        if (createdProducts.length) {
            await q('DELETE FROM ProductVariants WHERE ProductID IN (?)', [createdProducts]).catch(() => {});
            await q('DELETE FROM Products WHERE ProductID IN (?)', [createdProducts]).catch(() => {});
        }
        if (createdSales.length) {
            await q('DELETE FROM SaleItems WHERE SaleID IN (?)', [createdSales]).catch(() => {});
            await q('DELETE FROM Sales WHERE SaleID IN (?)', [createdSales]).catch(() => {});
        }
        await q('UPDATE Users SET WalletAmount = ? WHERE UserID = ?', [user.WalletAmount, user.UserID]);
        await q('UPDATE ProductVariants SET AvailableQty = ? WHERE VariantID = ?', [variant.AvailableQty, variant.VariantID]);
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
