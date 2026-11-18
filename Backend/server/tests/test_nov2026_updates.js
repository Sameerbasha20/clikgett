'use strict';
// Nov 2026 batch: admin mobile / OTP login (incl. lockout and code separation), milestone
// payouts, abandoned-cart notify and timings, picture notifications, home sections list.
// Runs against the local stack (API_URL, default http://127.0.0.1:5001/api) and the local
// database. Everything it creates is removed at the end.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('./testDatabaseGuard')();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');

const API = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));

let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
    if (cond) { passed++; console.log(`  ✅ ${msg}`); } else { failed++; console.error(`  ❌ ${msg}`); }
};

async function call(method, url, body, token) {
    const res = await fetch(API + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `token ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
}

const cleanup = [];

async function adminLoginTests() {
    console.log('\n[1] Admin login: mobile number + password, Login with OTP, lockout');
    const passwords = require('../utils/password');
    const PASSWORD = 'MobileLogin#2026';
    // A mobile number no other admin has.
    let mobile;
    do { mobile = `9${String(crypto.randomInt(100000000, 999999999))}`; }
    while ((await q('SELECT 1 FROM AdminUsers WHERE MobileNumber = ?', [mobile])).length);
    const email = `mobile-login-test-${Date.now()}@example.com`;
    const ins = await q(
        "INSERT INTO AdminUsers (FirstName, LastName, EmailID, Password, Role, Status, ProfilePic, MobileNumber, AdminRole) VALUES ('Mobile', 'Test', ?, ?, 1, 1, 'NA', ?, 'super')",
        [email, passwords.hash(PASSWORD), mobile]);
    const adminId = ins.insertId;
    cleanup.push(() => q('DELETE FROM AdminAuthAuditLogs WHERE AdminID = ?', [adminId]));
    cleanup.push(() => q('DELETE FROM AdminUsers WHERE AdminID = ?', [adminId]));

    let r = await call('POST', '/adminuser/login', { EmailID: mobile, Password: PASSWORD });
    ok(r.data && r.data.Status === 1 && r.data.require2FA === true, 'mobile number + password starts 2FA, like email');
    r = await call('POST', '/adminuser/login', { EmailID: `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`, Password: PASSWORD });
    ok(r.data && r.data.Status === 1, '"+91 98765 43210" format is accepted');
    r = await call('POST', '/adminuser/login', { EmailID: email, Password: PASSWORD });
    ok(r.data && r.data.Status === 1, 'email + password still works');
    r = await call('POST', '/adminuser/login', { EmailID: mobile, Password: 'wrong-password' });
    ok(r.status === 400 && r.data.Status === 0, 'wrong password with mobile number is refused');
    ok(!/2FA|token/i.test(JSON.stringify(r.data)), 'refusal gives no session');

    // Login with OTP
    r = await call('POST', '/adminuser/login-otp/send', { MobileNumber: '9000000000' });
    ok(r.data && r.data.Status === 1 && !r.data.demoOtp, 'unknown number gets the same generic reply (no account check leak)');
    r = await call('POST', '/adminuser/login-otp/send', { MobileNumber: '12345' });
    ok(r.status === 400, 'invalid number is rejected');
    r = await call('POST', '/adminuser/login-otp/send', { MobileNumber: mobile });
    ok(r.data && r.data.Status === 1, 'code sent to registered admin mobile');
    const code = r.data && r.data.demoOtp;
    ok(/^\d{6}$/.test(String(code || '')), 'local development returns the demo code (production sends SMS only)');
    r = await call('POST', '/adminuser/login-otp/send', { MobileNumber: mobile });
    ok(r.status === 429, 'resend within 30 seconds is refused');

    // Lockout: 5 wrong codes lock the account for 15 minutes, even for the right code.
    const wrong = code === '000000' ? '111111' : '000000';
    let last;
    for (let i = 1; i <= 5; i++) last = await call('POST', '/adminuser/login-otp/verify', { MobileNumber: mobile, OTP: wrong });
    ok(last.status === 403 && /locked/i.test(last.data.Message), '5th wrong code locks the account');
    r = await call('POST', '/adminuser/login-otp/verify', { MobileNumber: mobile, OTP: code });
    ok(r.status === 403 && !r.data.token, 'correct code is refused while locked');
    r = await call('POST', '/adminuser/login', { EmailID: mobile, Password: PASSWORD });
    ok(r.status === 403, 'password login is also blocked while locked');

    // Unlock (as 15 minutes passing would), then a fresh code logs in exactly once.
    await q('UPDATE AdminUsers SET TwoFactorLockedUntil = NULL, TwoFactorFailedAttempts = 0, TwoFactorSmsSentAt = NULL WHERE AdminID = ?', [adminId]);
    r = await call('POST', '/adminuser/login-otp/send', { MobileNumber: mobile });
    const code2 = r.data && r.data.demoOtp;
    r = await call('POST', '/adminuser/login-otp/verify', { MobileNumber: mobile, OTP: code2 });
    ok(r.data && r.data.Status === 1 && r.data.token, 'right code logs in and returns a session');
    const token = r.data && r.data.token;
    const probe = await call('GET', '/rewards/all', undefined, token);
    ok(probe.status === 200 && probe.data.Status === 1, 'that session works on admin pages');
    r = await call('POST', '/adminuser/login-otp/verify', { MobileNumber: mobile, OTP: code2 });
    ok(r.status === 400 && !r.data.token, 'the same code cannot be used twice');

    // A 2FA SMS code (different hash) can never be used for Login with OTP.
    const tfaCode = '424242';
    const tfaHash = crypto.createHmac('sha256', process.env.SECRET_KEY).update(`${adminId}:${tfaCode}`).digest('hex');
    await q('UPDATE AdminUsers SET TwoFactorSmsCodeHash = ?, TwoFactorSmsExpiresAt = DATE_ADD(NOW(), INTERVAL 5 MINUTE) WHERE AdminID = ?', [tfaHash, adminId]);
    r = await call('POST', '/adminuser/login-otp/verify', { MobileNumber: mobile, OTP: tfaCode });
    ok(r.status === 400 && !r.data.token, 'a 2FA SMS code is rejected by Login with OTP');

    // Expired code
    await q('UPDATE AdminUsers SET TwoFactorFailedAttempts = 0, TwoFactorSmsSentAt = NULL WHERE AdminID = ?', [adminId]);
    r = await call('POST', '/adminuser/login-otp/send', { MobileNumber: mobile });
    const code3 = r.data && r.data.demoOtp;
    await q('UPDATE AdminUsers SET TwoFactorSmsExpiresAt = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE AdminID = ?', [adminId]);
    r = await call('POST', '/adminuser/login-otp/verify', { MobileNumber: mobile, OTP: code3 });
    ok(r.status === 400 && /expired/i.test(r.data.Message), 'an expired code is rejected');

    const [audit] = await q("SELECT COUNT(*) AS n FROM AdminAuthAuditLogs WHERE AdminID = ? AND Action LIKE 'LOGIN_OTP%'", [adminId]);
    ok(audit.n >= 3, `OTP logins are audited (${audit.n} entries)`);
    return token;
}

async function milestoneTests(adminToken) {
    console.log('\n[2] Milestone rewards: admin validation and payout once');
    let r = await call('POST', '/rewards/create', { RewardName: 'Bad', TriggerValue: 0, RewardValue: 50 }, adminToken);
    ok(r.status === 400, '0 orders is rejected');
    r = await call('POST', '/rewards/create', { RewardName: 'Bad', TriggerValue: 5, RewardValue: 99999 }, adminToken);
    ok(r.status === 400, 'amount above ₹5000 is rejected');

    // A customer with delivered orders and no active milestone at that count.
    const [cust] = await q(`SELECT o.UserID, COUNT(*) AS n FROM Orders o JOIN Users u ON u.UserID = o.UserID
                             WHERE o.OrderStatus = 1 GROUP BY o.UserID HAVING n BETWEEN 1 AND 500
                             AND n NOT IN (SELECT TriggerValue FROM Rewards WHERE Status = 1) LIMIT 1`);
    if (!cust) { ok(false, 'no local customer with delivered orders to test payouts'); return; }
    const userId = cust.UserID;
    const n = Number(cust.n);
    const before = await q('SELECT RewardID FROM Rewards WHERE Status = 1 AND TriggerValue <= ?', [n]);
    const paidBefore = await q('SELECT RewardID FROM UserRewards WHERE UserID = ?', [userId]);
    const unpaidOthers = before.filter((b) => !paidBefore.some((p) => p.RewardID === b.RewardID));

    r = await call('POST', '/rewards/create', { RewardName: 'Test Milestone', TriggerValue: n, RewardValue: 10, RewardType: 'coupon', TriggerType: 'total_spend' }, adminToken);
    ok(r.data && r.data.Status === 1, `milestone created for ${n} orders`);
    const rewardId = r.data && r.data.RewardID;
    cleanup.push(() => q('DELETE FROM Rewards WHERE RewardID = ?', [rewardId]));
    const [saved] = await q('SELECT RewardType, TriggerType FROM Rewards WHERE RewardID = ?', [rewardId]);
    ok(saved && saved.RewardType === 'wallet_credit' && saved.TriggerType === 'order_count', 'saved as ClikGett Cash / delivered orders whatever the form sent');
    r = await call('POST', '/rewards/create', { RewardName: 'Duplicate', TriggerValue: n, RewardValue: 10 }, adminToken);
    ok(r.status === 400, 'a second active milestone at the same count is rejected');

    const userToken = jwt.sign({ UserID: userId }, process.env.SECRET_KEY, { expiresIn: 600 });
    r = await call('GET', '/rewards/myMilestones', undefined, userToken);
    const mine = r.data && (r.data.Milestones || []).find((m) => m.RewardID === rewardId);
    ok(mine && mine.RewardType === 'wallet_cashback' && mine.IsCompleted === true && mine.IsPaid === false,
        'app sees it as reached, not yet paid, with the type the app understands');
    ok(!(r.data.Milestones || []).some((m) => [101, 102, 103, 104].includes(m.RewardID)), 'no built-in example tiers are returned');

    if (unpaidOthers.length) {
        ok(true, `(skipping payout check: customer has ${unpaidOthers.length} other unpaid milestone(s))`);
        return;
    }
    const [{ WalletAmount: walletBefore }] = await q('SELECT WalletAmount FROM Users WHERE UserID = ?', [userId]);
    const MilestoneRewards = require('../services/MilestoneRewards');
    const paid = await MilestoneRewards.awardForUser(userId);
    cleanup.push(async () => {
        const rows = await q('SELECT WalletID, Amount FROM Wallets WHERE UserID = ? AND ContentType = 8 AND ContentID = ?', [userId, rewardId]);
        for (const w of rows) {
            await q('UPDATE Users SET WalletAmount = WalletAmount - ? WHERE UserID = ?', [w.Amount, userId]);
            await q('DELETE FROM Wallets WHERE WalletID = ?', [w.WalletID]);
        }
        await q('DELETE FROM UserRewards WHERE UserID = ? AND RewardID = ?', [userId, rewardId]);
        await q("DELETE FROM UserNotifications WHERE UserID = ? AND Title = '🎉 Test Milestone unlocked!'", [userId]);
    });
    ok(paid.length === 1 && paid[0].RewardID === rewardId, 'reached milestone is paid');
    const [{ WalletAmount: walletAfter }] = await q('SELECT WalletAmount FROM Users WHERE UserID = ?', [userId]);
    ok(Math.abs(Number(walletAfter) - Number(walletBefore) - 10) < 0.001, 'wallet balance went up by ₹10');
    const ledger = await q('SELECT Amount, Description FROM Wallets WHERE UserID = ? AND ContentType = 8 AND ContentID = ?', [userId, rewardId]);
    ok(ledger.length === 1 && /Milestone reward: Test Milestone/.test(ledger[0].Description), 'one wallet entry with a clear description');
    const again = await Promise.all([MilestoneRewards.awardForUser(userId), MilestoneRewards.awardForUser(userId)]);
    ok(again.every((p) => p.length === 0), 'never paid twice (two runs at the same time)');
    const ledger2 = await q('SELECT COUNT(*) AS c FROM Wallets WHERE UserID = ? AND ContentType = 8 AND ContentID = ?', [userId, rewardId]);
    ok(ledger2[0].c === 1, 'still one wallet entry');
    r = await call('GET', '/rewards/myMilestones', undefined, userToken);
    const mine2 = (r.data.Milestones || []).find((m) => m.RewardID === rewardId);
    ok(mine2 && mine2.IsPaid === true, 'app now shows it as paid');
    r = await call('GET', '/rewards/userprogress', undefined, adminToken);
    ok((r.data.Progress || []).some((p) => p.UserID === userId && p.RewardID === rewardId), 'admin payouts list shows it');

    // An older milestone row (not saved from the fixed page) is never paid or shown.
    const legacy = await q("INSERT INTO Rewards (RewardName, Description, RewardType, TriggerType, TriggerValue, RewardValue, Status) VALUES ('Legacy Test', 'old row', 'wallet_cashback', 'order_count', ?, 50, 1)", [n]);
    cleanup.push(() => q('DELETE FROM Rewards WHERE RewardID = ?', [legacy.insertId]));
    const legacyPaid = await MilestoneRewards.awardForUser(userId);
    ok(legacyPaid.length === 0, 'an older milestone row is not paid until an admin saves it on the new page');
    r = await call('GET', '/rewards/myMilestones', undefined, userToken);
    ok(!(r.data.Milestones || []).some((m) => m.RewardID === legacy.insertId), 'and customers are not shown it');
}

async function abandonedCartTests(adminToken) {
    console.log('\n[3] Abandoned carts: 6-hour timing and notify one customer');
    let r = await call('GET', '/carts/abandoned/list', undefined, adminToken);
    ok(r.data && r.data.Status === 1, 'list loads');
    const rows = (r.data && r.data.AbandonedCarts) || [];
    ok(rows.every((c) => Number(c.HoursSinceActivity) >= 6), 'every listed cart is idle at least 6 hours');
    const sample = rows.find((c) => c.LastActivity && c.AbandonedAt);
    if (sample) {
        const gap = (new Date(sample.AbandonedAt) - new Date(sample.LastActivity)) / 3600000;
        ok(Math.abs(gap - 6) < 0.01, 'abandoned time is last activity + 6 hours');
    }

    const [cart] = await q(`SELECT c.CartID, c.UserID FROM Carts c JOIN CartItems ci ON ci.CartID = c.CartID
                             WHERE c.isOrderLinked = 1 AND c.UserID IS NOT NULL GROUP BY c.CartID, c.UserID LIMIT 1`);
    if (!cart) { ok(false, 'no local open cart to test notify'); return; }
    const logBefore = await q("SELECT LogID, ReminderCount, ReminderSentAt FROM AbandonedCartLogs WHERE CartID = ? AND Status = 'active'", [cart.CartID]);
    const [{ m: maxNotif }] = await q('SELECT COALESCE(MAX(NotificationID), 0) AS m FROM UserNotifications');
    cleanup.push(async () => {
        await q('DELETE FROM UserNotifications WHERE NotificationID > ? AND UserID = ? AND Title = ?', [maxNotif, cart.UserID, 'Test reminder']);
        if (logBefore.length) {
            await q('UPDATE AbandonedCartLogs SET ReminderCount = ?, ReminderSentAt = ? WHERE LogID = ?', [logBefore[0].ReminderCount, logBefore[0].ReminderSentAt, logBefore[0].LogID]);
        } else {
            await q("DELETE FROM AbandonedCartLogs WHERE CartID = ? AND Status = 'active'", [cart.CartID]);
        }
    });

    r = await call('POST', '/carts/abandoned/notify', { CartID: cart.CartID, Title: 'Test reminder', Message: 'Your cart is waiting (test)' }, adminToken);
    ok(r.data && r.data.Status === 1, `notify one customer: ${r.data && r.data.Message}`);
    const notes = await q('SELECT Message FROM UserNotifications WHERE NotificationID > ? AND UserID = ? AND Title = ?', [maxNotif, cart.UserID, 'Test reminder']);
    ok(notes.length === 1, 'message added to that customer\'s in-app notifications only');
    const [logAfter] = await q("SELECT ReminderCount FROM AbandonedCartLogs WHERE CartID = ? AND Status = 'active'", [cart.CartID]);
    ok(logAfter && Number(logAfter.ReminderCount) >= 1, 'counted as a reminder on the cart');
    r = await call('POST', '/carts/abandoned/notify', { CartID: 999999999 }, adminToken);
    ok(r.status === 404, 'unknown cart is rejected');
    r = await call('POST', '/carts/abandoned/notify', { CartID: cart.CartID });
    ok(r.status === 401, 'needs an admin login');

    const RetentionEngine = require('../services/RetentionEngine');
    ok(RetentionEngine.ABANDONED_AFTER_HOURS === 6 && RetentionEngine.GRACE_FROM_HOURS === 4, 'timings: grace from 4h, abandoned after 6h');
    const { execSync } = require('child_process');
    const backendLog = execSync('docker logs clikgett-backend 2>&1').toString();
    ok(/Automatic abandoned-cart reminders are off/.test(backendLog), 'automatic reminders to customers are off by default');
}

async function notificationImageTests(adminToken) {
    console.log('\n[4] Picture notifications');
    const media = require('../utils/media');
    ok(media.toStoredUrl('https://api.example.com/media/Notifications/a.gif') === `${media.TOKEN}Notifications/a.gif`, 'uploaded picture link is stored in portable form');
    ok(media.publicUrl(`${media.TOKEN}Notifications/a.gif`, { protocol: 'https', get: () => 'api.example.com' }).endsWith('/media/Notifications/a.gif'), 'push gets the full public address');
    ok(media.isPublicKey('Notifications/a.gif'), 'notification pictures are public');

    let r = await call('POST', '/adminuser/upload-url', { folder: 'Notifications', fileName: 'promo.gif', contentType: 'image/gif' }, adminToken);
    ok(r.data && r.data.Status === 1 && /Notifications\/promo\.gif/.test(r.data.location || ''), 'admin can upload a GIF to Notifications');
    r = await call('POST', '/adminuser/upload-url', { folder: 'Notifications', fileName: 'x.svg', contentType: 'image/svg+xml' }, adminToken);
    ok(r.status === 400, 'other file types are refused');
    r = await call('POST', '/adminuser/sendnotifications', { Title: 'T', Message: 'M', ImageUrl: 'ftp://x/y.gif' }, adminToken);
    ok(r.status === 400, 'a bad picture link is rejected before anything is sent');

    // One customer gets a picture notification; the app's list returns a fetchable address.
    const [user] = await q('SELECT UserID FROM Users WHERE IFNULL(Status, 1) <> 2 ORDER BY UserID LIMIT 1');
    const CommonController = require('../controllers/CommonController');
    const id = await CommonController.Send_Notification({
        Title: 'Picture test', Message: 'Has a picture',
        ImageUrl: `${media.TOKEN}Notifications/promo.gif`, PushImageUrl: 'https://example.com/media/Notifications/promo.gif',
    }, user.UserID, 'admin');
    cleanup.push(() => q('DELETE FROM UserNotifications WHERE NotificationID = ?', [id]));
    const userToken = jwt.sign({ UserID: user.UserID }, process.env.SECRET_KEY, { expiresIn: 600 });
    r = await call('GET', '/users/notifications', undefined, userToken);
    const list = (r.data && (r.data.Notifications || r.data.notifications || r.data.data)) || [];
    const mine = list.find((n) => n.NotificationID === id);
    ok(mine && /^https?:\/\/[^/]+\/media\/Notifications\/promo\.gif$/.test(mine.ImageUrl || ''), 'app list returns the picture as a full link');
}

async function homeSectionsTests(adminToken) {
    console.log('\n[5] Home sections list');
    const r = await call('GET', '/admin-home-sections/sections?sortBy=DisplayOrder&sortOrder=ASC', undefined, adminToken);
    ok(r.data && r.data.Status === 1 && Array.isArray(r.data.Sections), 'list loads');
    ok(Array.isArray(r.data.Warnings) && r.data.Warnings.length === 0, 'no section failed to load its products or categories');
}

(async () => {
    console.log('==================================================');
    console.log('NOV 2026 UPDATES TEST SUITE');
    console.log('==================================================');
    try {
        const token = await adminLoginTests();
        await milestoneTests(token);
        await abandonedCartTests(token);
        await notificationImageTests(token);
        await homeSectionsTests(token);
    } catch (err) {
        failed++;
        console.error('  ❌ Suite crashed:', err && err.stack);
    } finally {
        for (const undo of cleanup.reverse()) {
            try { await undo(); } catch (e) { console.error('  cleanup failed:', e.message); }
        }
        pool.end();
        console.log(`\n${passed} passed, ${failed} failed`);
        process.exit(failed ? 1 : 0);
    }
})();
