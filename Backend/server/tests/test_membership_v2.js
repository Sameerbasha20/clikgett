// Version 2 membership configuration: plan details, benefit limits, category discounts, admin-managed members.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_membership_v2.js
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
const near = (a, b) => Math.abs((parseFloat(a) || 0) - (parseFloat(b) || 0)) < 0.011;
const NEAR = { Latitude: 15.8281, Longitude: 78.0373 };

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `Bearer ${sign({ AdminID: admin.AdminID })}`;
    const [user] = await q("SELECT UserID, MobileNumber, WalletAmount FROM Users WHERE MobileNumber = '9999999999' LIMIT 1");
    const CUSTOMER = `bearer ${sign({ UserID: user.UserID })}`;
    const [variant] = await q(
        `SELECT V.ProductID, V.VariantID, V.OfferPrice, V.Price, V.AvailableQty, V.maxQty, P.CategoryID FROM ProductVariants V
           JOIN Products P ON P.ProductID = V.ProductID
          WHERE V.Status = 1 AND P.Status = 1 AND V.AvailableQty >= 30 AND V.OfferPrice BETWEEN 40 AND 120 AND P.CategoryID IS NOT NULL
            AND (V.Buy2Price IS NULL OR V.Buy2Price = 0)
            AND V.ProductID NOT IN (SELECT ProductID FROM buy_more_config)
            AND V.ProductID NOT IN (SELECT ProductID FROM product_unlocks WHERE Status = 1)
            AND V.ProductID NOT IN (SELECT ProductID FROM SaleItems)
            AND V.ProductID NOT IN (SELECT ProductID FROM membership_product_prices)
            AND V.ProductID NOT IN (SELECT ProductID FROM product_restrictions WHERE Status = 1)
            AND P.CategoryID NOT IN (SELECT CategoryID FROM product_restrictions WHERE Status = 1 AND CategoryID IS NOT NULL)
          ORDER BY V.VariantID LIMIT 1`);
    const [storeMode] = await q('SELECT StoreMode, StoreModeUntil FROM AdminShopToggleSettings LIMIT 1');
    const oldMemberships = (await q('SELECT UserMembershipID FROM UserMemberships WHERE UserID = ?', [user.UserID])).map((r) => r.UserMembershipID);
    const parkedCarts = (await q('SELECT CartID FROM Carts WHERE UserID = ? AND isOrderLinked = 1', [user.UserID])).map((c) => c.CartID);
    if (parkedCarts.length) await q('UPDATE Carts SET isOrderLinked = 9 WHERE CartID IN (?)', [parkedCarts]);
    // Hide the test user's own memberships during the run
    if (oldMemberships.length) await q('UPDATE UserMemberships SET UserID = -UserID WHERE UserMembershipID IN (?)', [oldMemberships]);
    const cart = await q('INSERT INTO Carts (UserID, Status, isOrderLinked, CreatedAt) VALUES (?, 1, 1, NOW())', [user.UserID]);
    const cartId = cart.insertId;
    const created = [];
    let planId = null;
    const setCart = async (qty) => {
        await q('DELETE FROM CartItems WHERE CartID = ?', [cartId]);
        await q('UPDATE Carts SET isOrderLinked = 1 WHERE CartID = ?', [cartId]);
        await q('INSERT INTO CartItems (CartID, ProductID, VariantID, Quantity, Price, Type, CreatedAt) VALUES (?, ?, ?, ?, ?, 1, NOW())',
            [cartId, variant.ProductID, variant.VariantID, qty, variant.OfferPrice]);
    };
    const bill = async () => (await call('POST', '/carts/bill', CUSTOMER, NEAR)).json.Bill;
    const offer = parseFloat(variant.OfferPrice);

    try {
        await q('UPDATE ProductVariants SET maxQty = 0 WHERE VariantID = ?', [variant.VariantID]);
        await q("UPDATE AdminShopToggleSettings SET StoreMode = 'OPEN', StoreModeUntil = NULL");

        // ---- Plan with details and limits
        let r = await call('POST', '/membership/plans/save', ADMIN, {
            PlanName: 'TEST Saver Plus', Price: 149, DurationDays: 30, FreeDelivery: 1, ExtraCashbackPercentage: 10,
            Description: 'Free delivery and extra cashback', Benefits: ['Free delivery above Rs 300', '1 free delivery per month'],
            Color: '#16A34A', SortOrder: 5, MemberFreeDeliveryMinOrder: 300, MaxCashbackPerOrder: '', FreeDeliveriesPerCycle: 1,
        });
        planId = r.json && r.json.PlanID;
        check('admin creates a plan with details and limits', r.json && r.json.Status === 1 && planId > 0, r.json && r.json.Message);
        check('bad colour refused', (await call('POST', '/membership/plans/save', ADMIN, { PlanName: 'x', Price: 1, DurationDays: 1, Color: 'green' })).status === 400);
        check('free deliveries per period must be a whole number', (await call('POST', '/membership/plans/save', ADMIN, { PlanName: 'x', Price: 1, DurationDays: 1, FreeDeliveriesPerCycle: 0.5 })).status === 400);
        const plans = (await call('GET', '/membership/plans', ADMIN)).json.Plans;
        const mine = plans.find((p) => p.PlanID === planId);
        check('admin list returns the details', mine && mine.Benefits.length === 2 && mine.Color === '#16A34A' && Number(mine.FreeDeliveriesPerCycle) === 1, JSON.stringify(mine && mine.Benefits));
        const forApp = (await call('GET', '/account/membership/plans', CUSTOMER)).json;
        const appPlan = forApp.Plans.find((p) => p.PlanID === planId);
        check('app plan list shows description and benefits', appPlan && appPlan.Description && Array.isArray(appPlan.Benefits) && appPlan.Benefits.length === 2);

        // ---- Admin gives the customer the plan
        r = await call('POST', '/membership/members/grant', ADMIN, { PlanID: planId, MobileNumber: user.MobileNumber, Note: 'test' });
        check('admin gives a membership', r.json && r.json.Status === 1, r.json && r.json.Message);
        check('unknown mobile refused', (await call('POST', '/membership/members/grant', ADMIN, { PlanID: planId, MobileNumber: '6000000001' })).status === 404);
        let members = (await call('GET', `/membership/members?q=${user.MobileNumber}`, ADMIN)).json.Members;
        const membership = members.find((m) => m.PlanID === planId);
        check('member listed as Active, given by admin', membership && membership.State === 'Active' && membership.Source === 'admin', JSON.stringify(membership));

        // ---- Free delivery: minimum order 300 for members (store-wide minimum stays higher)
        await setCart(Math.max(1, Math.floor(250 / offer)));
        let b = await bill();
        check('member below plan minimum: delivery charged', b.FreeDeliveryApplied === false && b.DeliveryFee > 0, `items ${b.ItemsTotal}, fee ${b.DeliveryFee}`);
        await setCart(Math.ceil(320 / offer));
        b = await bill();
        const storeMin = b.FreeDeliveryThreshold;
        if (b.ItemsTotal < storeMin) {
            check('member above plan minimum: free delivery from membership', b.FreeDeliveryApplied === true && b.FreeDeliveryReason === 'membership', `items ${b.ItemsTotal}, reason ${b.FreeDeliveryReason}`);
            check('free deliveries left reported', b.MemberFreeDeliveriesLeft === 1, String(b.MemberFreeDeliveriesLeft));
            // Use it on an order, then the second one pays delivery
            r = await call('POST', '/orders/createorder', CUSTOMER, { ...NEAR, Address: 'TEST ORDER - membership test', PaymentMethod: 'COD' });
            if (r.json && r.json.OrderID) created.push(r.json.OrderID);
            const [o] = created.length ? await q('SELECT MemberFreeDelivery, DeliverCharges FROM Orders WHERE OrderID = ?', [created[0]]) : [{}];
            check('order records the membership free delivery', r.json && r.json.Status === 1 && Number(o.MemberFreeDelivery) === 1, r.json && r.json.Message);
            await setCart(Math.ceil(320 / offer));
            b = await bill();
            check('after the free delivery is used: delivery charged', b.FreeDeliveryApplied === false && b.MemberFreeDeliveriesLeft === 0, `left ${b.MemberFreeDeliveriesLeft}`);
        } else {
            console.log('SKIP  membership free-delivery checks (store minimum too low for this test)');
        }

        // ---- Cashback cap per order
        await q('UPDATE MembershipPlans SET FreeDeliveriesPerCycle = NULL WHERE PlanID = ?', [planId]);
        await setCart(Math.ceil(320 / offer));
        const uncapped = (await bill()).CashbackEarned;
        await q('UPDATE MembershipPlans SET MaxCashbackPerOrder = 1 WHERE PlanID = ?', [planId]);
        const capped = (await bill()).CashbackEarned;
        check('member extra cashback is capped per order', capped < uncapped, `${uncapped} -> ${capped}`);

        // ---- Category discount: 20% off the category for this plan
        r = await call('POST', '/membership/category-discounts/save', ADMIN, { PlanID: planId, CategoryID: variant.CategoryID, DiscountPercent: 20 });
        check('admin saves a category discount', r.json && r.json.Status === 1, r.json && r.json.Message);
        check('discount above 90% refused', (await call('POST', '/membership/category-discounts/save', ADMIN, { PlanID: planId, CategoryID: variant.CategoryID, DiscountPercent: 95 })).status === 400);
        await setCart(2);
        b = await bill();
        const line = b.Items.find((i) => i.VariantID === variant.VariantID);
        check('member pays 20% less on the category', line && near(line.UnitPrice, Math.round(offer * 0.8 * 100) / 100), `${offer} -> ${line && line.UnitPrice}`);
        const detail = JSON.stringify((await call('GET', `/products/detail/${variant.ProductID}`, CUSTOMER)).json || {});
        check('product data shows the member price', detail.includes(`"MemberPrice":${Math.round(offer * 0.8 * 100) / 100}`), 'MemberPrice in product detail');
        const discounts = (await call('GET', `/membership/plans/${planId}/category-discounts`, ADMIN)).json.Discounts;
        check('category discounts listed for the plan', discounts.length === 1 && Number(discounts[0].DiscountPercent) === 20);

        // ---- Extend and cancel
        members = (await call('GET', `/membership/members?q=${user.MobileNumber}`, ADMIN)).json.Members;
        const um = members.find((m) => m.PlanID === planId);
        r = await call('POST', '/membership/members/extend', ADMIN, { UserMembershipID: um.UserMembershipID, Days: 10 });
        const [afterExtend] = await q('SELECT EndDate FROM UserMemberships WHERE UserMembershipID = ?', [um.UserMembershipID]);
        check('admin extends by 10 days', r.json && r.json.Status === 1 && Math.round((new Date(afterExtend.EndDate) - new Date(um.EndDate)) / 86400000) === 10, r.json && r.json.Message);
        r = await call('POST', '/membership/members/cancel', ADMIN, { UserMembershipID: um.UserMembershipID, Note: 'test cancel' });
        check('admin cancels the membership', r.json && r.json.Status === 1, r.json && r.json.Message);
        b = await bill();
        const after = b.Items.find((i) => i.VariantID === variant.VariantID);
        check('after cancelling: normal price again', after && near(after.UnitPrice, offer), `${after && after.UnitPrice}`);

        // ---- Plan with history is archived, not deleted
        r = await call('POST', '/membership/plans/delete', ADMIN, { PlanID: planId });
        check('plan with members is archived instead of deleted', r.json && r.json.Archived === true, r.json && r.json.Message);
        const appAfter = (await call('GET', '/account/membership/plans', CUSTOMER)).json.Plans;
        check('archived plan is hidden from the app', !appAfter.some((p) => p.PlanID === planId));
    } finally {
        await q('UPDATE AdminShopToggleSettings SET StoreMode = ?, StoreModeUntil = ?', [storeMode.StoreMode, storeMode.StoreModeUntil]);
        if (created.length) {
            await q('DELETE FROM OrderStatusTimeline WHERE OrderID IN (?)', [created]).catch(() => {});
            await q('DELETE FROM OrderItems WHERE OrderID IN (?)', [created]);
            await q('DELETE FROM Wallets WHERE ContentID IN (?) AND UserID = ?', [created, user.UserID]).catch(() => {});
            await q('DELETE FROM Orders WHERE OrderID IN (?)', [created]);
        }
        if (planId) {
            await q('DELETE FROM UserMemberships WHERE PlanID = ?', [planId]);
            await q('DELETE FROM membership_category_discounts WHERE PlanID = ?', [planId]);
            await q('DELETE FROM MembershipPlans WHERE PlanID = ?', [planId]);
        }
        if (oldMemberships.length) await q('UPDATE UserMemberships SET UserID = -UserID WHERE UserMembershipID IN (?)', [oldMemberships]);
        await q("DELETE FROM UserNotifications WHERE UserID = ? AND CreatedAt > NOW() - INTERVAL 10 MINUTE", [user.UserID]).catch(() => {});
        await q('DELETE FROM CartItems WHERE CartID = ?', [cartId]);
        await q('DELETE FROM Carts WHERE CartID = ?', [cartId]);
        if (parkedCarts.length) await q('UPDATE Carts SET isOrderLinked = 1 WHERE CartID IN (?)', [parkedCarts]);
        await q('UPDATE Users SET WalletAmount = ? WHERE UserID = ?', [user.WalletAmount, user.UserID]);
        await q('UPDATE ProductVariants SET AvailableQty = ?, maxQty = ? WHERE VariantID = ?', [variant.AvailableQty, variant.maxQty, variant.VariantID]);
    }
    const failed = results.filter((x) => !x).length;
    console.log(`\n${results.length - failed}/${results.length} passed against ${BASE}`);
    process.exit(failed ? 1 : 0);
})().catch((err) => {
    console.error('FAIL  unexpected error', err);
    process.exit(1);
});
