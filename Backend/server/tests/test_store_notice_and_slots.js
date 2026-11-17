// Version 2: store notice (high demand / rain) and scheduled-delivery slots.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_store_notice_and_slots.js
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
const NEAR = { Latitude: 15.8281, Longitude: 78.0373 };
const SAVED_COLS = ['StoreNoticeEnabled', 'StoreNoticeType', 'StoreNoticeText', 'StoreNoticeUntil', 'NoticeExtraETAMinutes',
    'SlotsEnabled', 'SlotStartHour', 'SlotEndHour', 'SlotIntervalMinutes', 'SlotLeadMinutes', 'SlotMaxDays', 'SlotMaxOrders', 'StoreMode', 'StoreModeUntil'];

(async () => {
    const [shop] = await q(`SELECT SettingID, ${SAVED_COLS.join(', ')} FROM AdminShopToggleSettings LIMIT 1`);
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `Bearer ${sign({ AdminID: admin.AdminID })}`;
    const [user] = await q("SELECT UserID FROM Users WHERE MobileNumber = '9999999999' LIMIT 1");
    const CUSTOMER = `bearer ${sign({ UserID: user.UserID })}`;
    const save = (body) => call('PUT', `/admintiming/updatesettings/${shop.SettingID}`, ADMIN, body);
    const created = [];
    const parkedCarts = (await q('SELECT CartID FROM Carts WHERE UserID = ? AND isOrderLinked = 1', [user.UserID])).map((c) => c.CartID);
    if (parkedCarts.length) await q('UPDATE Carts SET isOrderLinked = 9 WHERE CartID IN (?)', [parkedCarts]);
    let cartId = null;
    let variant = null;

    try {
        // ---- Defaults match the 1.2.5 app (2-hour slots 8 AM - 10 PM, 1 hour lead, 30 days)
        await save({ SlotsEnabled: 1, SlotStartHour: 8, SlotEndHour: 22, SlotIntervalMinutes: 120, SlotLeadMinutes: 60, SlotMaxDays: 30, SlotMaxOrders: '' });
        let slots = (await call('GET', '/orders/delivery-slots')).json;
        const tomorrow = slots.Days.find((d) => d.DayLabel === 'Tomorrow');
        check('slots: public list, tomorrow has 7 two-hour slots', slots.Status === 1 && tomorrow && tomorrow.Slots.length === 7, JSON.stringify(tomorrow && tomorrow.Slots.map((s) => s.Label)));
        check('slots: first label 8 AM - 10 AM', tomorrow && tomorrow.Slots[0].Label === '8 AM - 10 AM', tomorrow && tomorrow.Slots[0].Label);
        check('slots: up to 30 days ahead', slots.Days[slots.Days.length - 1].Date === moment().utcOffset(330).add(30, 'days').format('YYYY-MM-DD'), slots.Days[slots.Days.length - 1].Date);

        // ---- Admin validation
        check('admin: slot end before start refused', (await save({ SlotStartHour: 12, SlotEndHour: 10 })).status === 400);
        check('admin: 20-minute slots refused', (await save({ SlotIntervalMinutes: 20 })).status === 400);
        check('admin: notice on without text refused', (await save({ StoreNoticeEnabled: 1, StoreNoticeText: '' })).status === 400);
        check('admin: unknown notice type refused', (await save({ StoreNoticeType: 'snow' })).status === 400);

        // ---- Admin changes slots: 3-hour slots 9 AM - 9 PM, 7 days
        await save({ SlotStartHour: 9, SlotEndHour: 21, SlotIntervalMinutes: 180, SlotMaxDays: 7 });
        slots = (await call('GET', '/orders/delivery-slots')).json;
        const t2 = slots.Days.find((d) => d.DayLabel === 'Tomorrow');
        check('slots follow admin settings (4 x 3-hour slots, 7 days)', t2 && t2.Slots.length === 4 && t2.Slots[0].Label === '9 AM - 12 PM' && slots.MaxDays === 7, JSON.stringify(t2 && t2.Slots.map((s) => s.Label)));

        // ---- Scheduled orders are checked against the slots
        variant = (await q(`SELECT V.ProductID, V.VariantID, V.OfferPrice, V.AvailableQty, V.maxQty FROM ProductVariants V JOIN Products P ON P.ProductID = V.ProductID
            WHERE V.Status = 1 AND P.Status = 1 AND V.AvailableQty >= 20 AND V.OfferPrice BETWEEN 40 AND 120 ORDER BY V.VariantID LIMIT 1`))[0];
        await q('UPDATE ProductVariants SET maxQty = 0 WHERE VariantID = ?', [variant.VariantID]); // test carts exceed the usual per-order maximum
        const cart = await q('INSERT INTO Carts (UserID, Status, isOrderLinked, CreatedAt) VALUES (?, 1, 1, NOW())', [user.UserID]);
        cartId = cart.insertId;
        const fillCart = async () => {
            await q('DELETE FROM CartItems WHERE CartID = ?', [cartId]);
            await q('UPDATE Carts SET isOrderLinked = 1 WHERE CartID = ?', [cartId]);
            await q('INSERT INTO CartItems (CartID, ProductID, VariantID, Quantity, Price, Type, CreatedAt) VALUES (?, ?, ?, ?, ?, 1, NOW())',
                [cartId, variant.ProductID, variant.VariantID, Math.ceil(300 / parseFloat(variant.OfferPrice)), variant.OfferPrice]);
        };
        const place = async (extra) => {
            await fillCart();
            const r = await call('POST', '/orders/createorder', CUSTOMER, { ...NEAR, Address: 'TEST ORDER - slots test', PaymentMethod: 'COD', ...extra });
            if (r.json && r.json.OrderID) created.push(r.json.OrderID);
            return r;
        };
        const tomorrowIst = moment().utcOffset(330).add(1, 'day').startOf('day');
        const utc = (m) => m.clone().utc().format('YYYY-MM-DD HH:mm:ss');

        let r = await place({ ScheduleStatus: 'Scheduled', ScheduledDateTime: utc(tomorrowIst.clone().add(10, 'hours')) });
        check('scheduled at a time that is not a slot start: refused', r.json && r.json.Status === 0 && r.json.SlotUnavailable === true, r.json && r.json.Message);
        r = await place({ ScheduleStatus: 'Scheduled', ScheduledDateTime: utc(tomorrowIst.clone().add(10, 'days').add(9, 'hours')) });
        check('scheduled beyond the allowed days: refused', r.json && r.json.Status === 0 && /up to 7 days/.test(r.json.Message || ''), r.json && r.json.Message);

        // Store closed: a valid slot is still accepted, "deliver now" is not
        await q("UPDATE AdminShopToggleSettings SET StoreMode = 'CLOSED', StoreModeUntil = NULL");
        r = await place({});
        check('store closed: deliver-now order refused', r.json && r.json.Status === 0 && r.json.StoreClosed === true, r.json && r.json.Message);
        const slotStart = utc(tomorrowIst.clone().add(12, 'hours'));
        r = await place({ ScheduleStatus: 'Scheduled', ScheduledDateTime: slotStart });
        check('store closed: order for a valid slot accepted', r.json && r.json.Status === 1, r.json && r.json.Message);
        await q("UPDATE AdminShopToggleSettings SET StoreMode = 'OPEN', StoreModeUntil = NULL");

        // Capacity: 1 order per slot -> that slot is full now
        await save({ SlotMaxOrders: 1 });
        slots = (await call('GET', '/orders/delivery-slots')).json;
        const full = slots.Days.find((d) => d.DayLabel === 'Tomorrow').Slots.find((s) => s.Start === slotStart);
        check('slot with its maximum orders shows as full', full && full.Full === true, JSON.stringify(full));
        r = await place({ ScheduleStatus: 'Scheduled', ScheduledDateTime: slotStart });
        check('full slot refused', r.json && r.json.Status === 0 && /full/.test(r.json.Message || ''), r.json && r.json.Message);

        // Scheduling off
        await save({ SlotsEnabled: 0 });
        slots = (await call('GET', '/orders/delivery-slots')).json;
        check('scheduling off: no slots offered', slots.Enabled === false && slots.Days.length === 0);
        r = await place({ ScheduleStatus: 'Scheduled', ScheduledDateTime: utc(tomorrowIst.clone().add(15, 'hours')) });
        check('scheduling off: scheduled order refused', r.json && r.json.Status === 0 && r.json.SlotUnavailable === true, r.json && r.json.Message);

        // ---- Notice
        await save({ StoreNoticeEnabled: 0 });
        let timing = (await call('GET', '/orders/checktiming')).json;
        check('no notice by default', timing.Notice === null, JSON.stringify(timing.Notice));
        await fillCart();
        const before = (await call('POST', '/carts/bill', CUSTOMER, NEAR)).json.Bill;
        await save({ StoreNoticeEnabled: 1, StoreNoticeType: 'rain', StoreNoticeText: 'Heavy rain in Kurnool - deliveries may take longer', NoticeExtraETAMinutes: 15, StoreNoticeUntil: '' });
        timing = (await call('GET', '/orders/checktiming')).json;
        check('notice shown to the app', timing.Notice && timing.Notice.Type === 'rain' && /Heavy rain/.test(timing.Notice.Text) && timing.Notice.ExtraMinutes === 15, JSON.stringify(timing.Notice));
        const after = (await call('POST', '/carts/bill', CUSTOMER, NEAR)).json.Bill;
        check('notice adds its minutes to the delivery time', after.EtaMinutes === before.EtaMinutes + 15, `${before.EtaMinutes} -> ${after.EtaMinutes}`);
        await save({ StoreNoticeUntil: moment().subtract(1, 'minute').toISOString() });
        timing = (await call('GET', '/orders/checktiming')).json;
        check('notice ends at its end time', timing.Notice === null, JSON.stringify(timing.Notice));
        const ended = (await call('POST', '/carts/bill', CUSTOMER, NEAR)).json.Bill;
        check('extra minutes stop when the notice ends', ended.EtaMinutes === before.EtaMinutes, `${ended.EtaMinutes}`);
    } finally {
        if (created.length) await q('DELETE FROM OrderItems WHERE OrderID IN (?)', [created]).catch(() => {});
        if (created.length) await q('DELETE FROM OrderStatusTimeline WHERE OrderID IN (?)', [created]).catch(() => {});
        if (created.length) await q('DELETE FROM Orders WHERE OrderID IN (?)', [created]).catch(() => {});
        if (cartId) { await q('DELETE FROM CartItems WHERE CartID = ?', [cartId]); await q('DELETE FROM Carts WHERE CartID = ?', [cartId]); }
        if (variant) await q('UPDATE ProductVariants SET AvailableQty = ?, maxQty = ? WHERE VariantID = ?', [variant.AvailableQty, variant.maxQty, variant.VariantID]);
        await q("DELETE FROM UserNotifications WHERE UserID = ? AND CreatedAt > NOW() - INTERVAL 10 MINUTE", [user.UserID]).catch(() => {});
        if (parkedCarts.length) await q('UPDATE Carts SET isOrderLinked = 1 WHERE CartID IN (?)', [parkedCarts]);
        const restore = SAVED_COLS.map((c) => `${c} = ?`).join(', ');
        await q(`UPDATE AdminShopToggleSettings SET ${restore} WHERE SettingID = ?`, [...SAVED_COLS.map((c) => shop[c]), shop.SettingID]);
    }
    const failed = results.filter((x) => !x).length;
    console.log(`\n${results.length - failed}/${results.length} passed against ${BASE}`);
    process.exit(failed ? 1 : 0);
})().catch((err) => {
    console.error('FAIL  unexpected error', err);
    process.exit(1);
});
