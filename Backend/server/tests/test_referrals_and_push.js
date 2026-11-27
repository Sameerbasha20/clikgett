// Referrals page APIs and the "send a test" notification option.
// Uses throwaway customers with no FCM token, so no real push is sent.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_referrals_and_push.js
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
    results.push(!!ok);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
};

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `token ${sign({ AdminID: admin.AdminID })}`;
    const stamp = Date.now() % 1000000;
    const code = `TSTREF${stamp}`;
    // 6000xxxxxN numbers are not real customers
    const mob = (n) => `6000${String(stamp).padStart(6, '0').slice(-5)}${n}`;
    const created = [];
    const addUser = async (fields) => {
        const r = await q('INSERT INTO Users SET ?', [{ FirstName: 'Test', LastName: 'Referral', FCMToken: null, CreatedAt: new Date(), ...fields }]);
        created.push(r.insertId);
        return r.insertId;
    };

    try {
        const referrer = await addUser({ FirstName: 'TestReferrer', MobileNumber: mob(1), MyReferralCode: code, ReferredBy: 'NA' });
        const joined1 = await addUser({ FirstName: 'TestJoinedOne', MobileNumber: mob(2), MyReferralCode: `${code}A`, ReferredBy: code.toLowerCase() });
        const joined2 = await addUser({ FirstName: 'TestJoinedTwo', MobileNumber: mob(3), MyReferralCode: `${code}B`, ReferredBy: code });
        const lost = await addUser({ FirstName: 'TestLostCode', MobileNumber: mob(4), MyReferralCode: `${code}C`, ReferredBy: `${code}ZZZ` });
        await q(`INSERT INTO ReferralClaims (ReferrerUserID, ReferredUserID, ReferralCode, Status, TriggerEvent, ReferrerRewardAmount, ReferredRewardAmount, CreditedAt)
                 VALUES (?, ?, ?, 'credited', 'first_order', 75, 25, NOW())`, [referrer, joined1, code]);

        // ---- overview
        let r = await call('GET', '/adminuser/referrals/overview', ADMIN);
        const t = r.json && r.json.Totals;
        check('overview: totals returned with config', r.json && r.json.Status === 1 && t && t.JoinedWithCode >= 3 && t.Rewarded >= 1 && t.UnknownCode >= 1 && 'Config' in r.json, JSON.stringify(t));

        // ---- who referred whom
        r = await call('GET', `/adminuser/referrals/list?referrer=${referrer}`, ADMIN);
        const rows = (r.json && r.json.Referrals) || [];
        const byId = Object.fromEntries(rows.map((x) => [x.UserID, x]));
        check('list: filter by referrer shows the 2 people (code matched ignoring case)', r.json && r.json.Total === 2 && byId[joined1] && byId[joined2], `${r.json && r.json.Total}`);
        check('list: rewarded row has both rewards', byId[joined1] && byId[joined1].State === 'rewarded' && byId[joined1].ReferrerRewardAmount === 75 && byId[joined1].ReferredRewardAmount === 25);
        check('list: other row is waiting for first order', byId[joined2] && byId[joined2].State === 'waiting' && byId[joined2].ReferrerRewardAmount === null);
        check('list: referrer name and mobile shown', byId[joined2] && byId[joined2].ReferrerFirstName === 'TestReferrer' && byId[joined2].ReferrerMobile === mob(1));

        r = await call('GET', `/adminuser/referrals/list?status=unknown&search=TestLostCode`, ADMIN);
        check('list: unknown code + search', r.json && r.json.Total === 1 && r.json.Referrals[0].UserID === lost && r.json.Referrals[0].State === 'unknown');
        r = await call('GET', `/adminuser/referrals/list?status=rewarded&search=${mob(2)}`, ADMIN);
        check('list: rewarded filter + mobile search', r.json && r.json.Total === 1 && r.json.Referrals[0].UserID === joined1);
        r = await call('GET', `/adminuser/referrals/list?search=${encodeURIComponent("%' OR 1=1 -- ")}`, ADMIN);
        check('list: search is escaped (no SQL injection, no error)', r.json && r.json.Status === 1 && r.json.Total === 0);
        r = await call('GET', '/adminuser/referrals/list?limit=5&page=1', ADMIN);
        check('list: paging limit respected', r.json && r.json.Referrals.length <= 5 && r.json.Limit === 5);

        // ---- top referrers
        r = await call('GET', `/adminuser/referrals/referrers?search=${code}`, ADMIN);
        const top = r.json && (r.json.Referrers || []).find((x) => x.UserID === referrer);
        check('referrers: counts joined, rewarded and earned', top && top.Joined === 2 && top.Rewarded === 1 && top.Earned === 75, JSON.stringify(top));

        // ---- access
        r = await call('GET', '/adminuser/referrals/overview', null);
        check('referrals need an admin login', r.status === 401 || r.status === 403 || (r.json && r.json.Status === 0));

        // ---- notification test send
        r = await call('POST', '/adminuser/sendnotifications', ADMIN, { Title: 'Test', Message: 'Test', TestMobile: '12345' });
        check('test send: invalid number refused', r.status === 400 && r.json && r.json.status === 0, r.json && r.json.Message);
        r = await call('POST', '/adminuser/sendnotifications', ADMIN, { Title: 'Test', Message: 'Test', TestMobile: '6999999999' });
        check('test send: unknown number refused', r.status === 404 && r.json && r.json.status === 0, r.json && r.json.Message);
        r = await call('POST', '/adminuser/sendnotifications', ADMIN, { Title: 'Test picture', Message: 'Only to the test account', TestMobile: mob(2), ImageUrl: 'https://example.com/offer.png' });
        const [note] = await q('SELECT * FROM UserNotifications WHERE UserID = ? ORDER BY 1 DESC LIMIT 1', [joined1]);
        const [others] = await q("SELECT COUNT(*) AS c FROM UserNotifications WHERE Title = 'Test picture' AND UserID <> ?", [joined1]);
        check('test send: only that customer gets it, picture kept', r.json && r.json.status === 1 && note && note.Title === 'Test picture' && /offer\.png/.test(note.ImageUrl || '') && others.c === 0, r.json && r.json.Message);
        r = await call('POST', '/adminuser/sendnotifications', ADMIN, { Title: 'x'.repeat(66), Message: 'Test', TestMobile: mob(2) });
        check('send: title over 65 characters refused', r.status === 400, r.json && r.json.Message);
        r = await call('POST', '/adminuser/sendnotifications', ADMIN, { Title: 'Test', Message: 'Test', TestMobile: mob(2), ImageUrl: 'https://example.com/file.exe' });
        check('send: non-image picture link refused', r.status === 400);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        if (created.length) {
            await q('DELETE FROM ReferralClaims WHERE ReferredUserID IN (?) OR ReferrerUserID IN (?)', [created, created]).catch(() => {});
            await q('DELETE FROM UserNotifications WHERE UserID IN (?)', [created]).catch(() => {});
            await q('DELETE FROM Users WHERE UserID IN (?)', [created]).catch(() => {});
        }
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
