// V2: birthday prompt after sign-up (services/CustomerRewards.js askBirthdays) and tidy pack sizes
// (utils/packText.js). Nothing is sent to Firebase: the sender is replaced by a recorder.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_v2_birthday_and_packs.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');
require('./testDatabaseGuard')();
const Rewards = require('../services/CustomerRewards');
const CommonController = require('../controllers/CommonController');
const { packText, packSql } = require('../utils/packText');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const call = async (method, path, token, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
};

(async () => {
    const sent = [];
    const original = CommonController.Send_Notification;
    CommonController.Send_Notification = async (body, userId) => { sent.push({ body, userId }); return 1; };
    const users = [];
    const [before] = await q('SELECT * FROM CustomerRewardSettings WHERE ID = 1');
    try {
        // ---- pack sizes
        check('pack: trailing zeros dropped', packText('50.000', 'gms') === '50 gms' && packText('0.500', 'kg') === '0.5 kg');
        check('pack: real decimals and whole numbers kept', packText('1.25', 'kg') === '1.25 kg' && packText('500', 'ml') === '500 ml' && packText('10.05', 'kg') === '10.05 kg');
        check('pack: empty stays empty', packText(null, null) === '' && packText('', 'kg') === 'kg');
        const [row] = await q(`SELECT ${packSql('x')} AS Unit FROM (SELECT '0.750' AS metricvalue, 'kg' AS metrictype) x`);
        check('pack: SQL gives the same text', row.Unit === '0.75 kg', row.Unit);

        // ---- birthday prompt
        const cols = await q(`SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
            AND ((TABLE_NAME = 'Users' AND COLUMN_NAME = 'BirthdayPromptAt') OR (TABLE_NAME = 'CustomerRewardSettings' AND COLUMN_NAME LIKE 'BirthdayPrompt%'))`);
        check('migration: prompt columns exist', cols.length === 5, cols.length);

        const stamp = String(Date.now()).slice(-6);
        const mk = async (tag, minutesAgo, dob = null) => {
            const id = (await q('INSERT INTO Users SET ?', [{ FirstName: `Bd${tag}`, LastName: 'Test', MobileNumber: `609${String(stamp).slice(-6)}${tag}`,
                Status: 1, DateOfBirth: dob }])).insertId;
            users.push(id);
            // Database time (UTC), like real sign-ups.
            await q('UPDATE Users SET CreatedAt = NOW() - INTERVAL ? MINUTE WHERE UserID = ?', [minutesAgo, id]);
            return id;
        };
        const due = await mk('1', 15);
        const tooSoon = await mk('2', 3);
        const old = await mk('3', 3 * 24 * 60);
        const hasDob = await mk('4', 15, '1990-05-05');
        const s = { ...before, BirthdayPromptEnabled: 1, BirthdayPromptAfterMinutes: 10, BirthdayPromptTitle: null, BirthdayPromptMessage: null, BirthdayEnabled: 1, BirthdayAmount: 50 };
        const mine = () => sent.filter((x) => users.includes(x.userId));

        await Rewards.askBirthdays(s);
        const first = mine();
        check('prompt: sent to the new customer after the delay', first.length === 1 && first[0].userId === due, JSON.stringify(first.map((x) => x.userId)));
        check('prompt: not too soon, not to old accounts, not when the birthday is known', !first.some((x) => [tooSoon, old, hasDob].includes(x.userId)));
        check('prompt: default text mentions the reward', /₹50/.test(first[0].body.Message) && /birthday/i.test(first[0].body.Title), first[0].body.Message);
        await Rewards.askBirthdays(s);
        check('prompt: only once', mine().length === 1);

        await q('UPDATE Users SET CreatedAt = NOW() - INTERVAL 20 MINUTE WHERE UserID = ?', [tooSoon]);
        await Rewards.askBirthdays({ ...s, BirthdayPromptEnabled: 0 });
        check('prompt: off sends nothing', mine().length === 1);
        await Rewards.askBirthdays({ ...s, BirthdayPromptTitle: 'Hi {name}', BirthdayPromptMessage: 'Add it for {amount}!' });
        const custom = mine().find((x) => x.userId === tooSoon);
        check('prompt: admin text with {name} and {amount}', custom && custom.body.Title === 'Hi Bd2' && custom.body.Message === 'Add it for ₹50!', custom && JSON.stringify(custom.body));
        const noReward = Rewards.promptText({ ...s, BirthdayEnabled: 0 }, { FirstName: 'A' });
        check('prompt: without a reward no amount is promised', !/₹/.test(noReward.message), noReward.message);

        // ---- admin settings
        const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
        const ADMIN = `token ${jwt.sign({ AdminID: admin.AdminID }, process.env.SECRET_KEY, { expiresIn: 600 })}`;
        const base = { ComebackEnabled: before.ComebackEnabled, ComebackInactiveDays: before.ComebackInactiveDays, ComebackAmount: before.ComebackAmount,
            ComebackValidHours: before.ComebackValidHours, BirthdayEnabled: before.BirthdayEnabled, BirthdayAmount: before.BirthdayAmount, BirthdayValidDays: before.BirthdayValidDays };
        const path = '/account/rewards/settings';
        const bad = await call('PUT', path, ADMIN, { ...base, BirthdayPromptEnabled: 1, BirthdayPromptAfterMinutes: 5000 });
        check('admin: delay over a day refused', bad.status === 400, bad.json && bad.json.Message);
        const ok = await call('PUT', path, ADMIN, { ...base, BirthdayPromptEnabled: 0, BirthdayPromptAfterMinutes: 30, BirthdayPromptTitle: ' Hello ', BirthdayPromptMessage: '' });
        const [now] = await q('SELECT BirthdayPromptEnabled, BirthdayPromptAfterMinutes, BirthdayPromptTitle, BirthdayPromptMessage FROM CustomerRewardSettings WHERE ID = 1');
        check('admin: prompt settings saved (empty text = default)', ok.json && ok.json.Status === 1 && now.BirthdayPromptEnabled === 0 && now.BirthdayPromptAfterMinutes === 30
            && now.BirthdayPromptTitle === 'Hello' && now.BirthdayPromptMessage === null, JSON.stringify(now));
    } catch (e) {
        check('no crash', false, e.stack);
    } finally {
        CommonController.Send_Notification = original;
        if (users.length) {
            await q('DELETE FROM UserNotifications WHERE UserID IN (?)', [users]).catch(() => {});
            await q('DELETE FROM Users WHERE UserID IN (?)', [users]);
        }
        await q(`UPDATE CustomerRewardSettings SET BirthdayPromptEnabled = ?, BirthdayPromptAfterMinutes = ?, BirthdayPromptTitle = ?, BirthdayPromptMessage = ? WHERE ID = 1`,
            [before.BirthdayPromptEnabled ?? 1, before.BirthdayPromptAfterMinutes ?? 10, before.BirthdayPromptTitle ?? null, before.BirthdayPromptMessage ?? null]);
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
