// App texts the admin can change (services/AppTexts.js, /api/app-texts) and the WhatsApp answer in
// notification preferences. Restores every text it changes.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_app_texts.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../utils/db');
require('./testDatabaseGuard')();
const { extract } = require('../tools/extract_app_texts');
const registry = require('../data/app_texts.json');

const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const call = async (method, path, token, body) => {
    const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
};
const sign = (p) => jwt.sign(p, process.env.SECRET_KEY, { expiresIn: 600 });

(async () => {
    const [admin] = await q('SELECT AdminID FROM AdminUsers WHERE Role = 1 LIMIT 1');
    const ADMIN = `token ${sign({ AdminID: admin.AdminID })}`;
    const plain = registry.texts.find((t) => !/\{/.test(t.default));
    const slotted = registry.texts.find((t) => /\{[a-z_]+\}/.test(t.default));
    const before = await q('SELECT TextKey, Value, UpdatedBy FROM AppTexts WHERE TextKey IN (?, ?)', [plain.key, slotted.key]);
    let userId = null;
    try {
        // The list matches the app code.
        const { texts, problems } = extract();
        check('registry is up to date with the app code', problems.length === 0 && texts.length === registry.texts.length, `${problems.length} problems, ${texts.length} vs ${registry.texts.length}`);
        check('registry has the app\'s texts', registry.texts.length > 300, registry.texts.length);

        // Admin only.
        const noAuth = await call('GET', '/app-texts/admin');
        check('admin list needs an admin', noAuth.status === 401 || noAuth.status === 403 || noAuth.json?.Status === 0, noAuth.status);
        const list = await call('GET', '/app-texts/admin', ADMIN);
        const flat = (list.json?.sections || []).flatMap((s) => s.texts);
        check('admin list: every text, grouped by screen', list.json?.Status === 1 && flat.length === registry.texts.length && list.json.sections.length > 5, `${flat.length} texts`);

        // Save a change; the app sees it.
        const changedText = `Test text ${Date.now() % 100000}`;
        const save = await call('PUT', '/app-texts/admin', ADMIN, { Texts: { [plain.key]: changedText } });
        check('save a text', save.json?.Status === 1, JSON.stringify(save.json));
        const app = await call('GET', '/app-texts');
        check('app gets the changed text', app.json?.Status === 1 && app.json.Texts?.[plain.key] === changedText);
        const same = await call('GET', `/app-texts?v=${encodeURIComponent(app.json.Version)}`);
        check('app with the same version gets "Same"', same.json?.Same === true && !same.json.Texts);
        const after = (await call('GET', '/app-texts/admin', ADMIN)).json.sections.flatMap((s) => s.texts).find((t) => t.key === plain.key);
        check('admin sees it as changed, with the app\'s own text', after.changed && after.value === changedText && after.default === plain.default);

        // Placeholders must stay.
        const missing = await call('PUT', '/app-texts/admin', ADMIN, { Texts: { [slotted.key]: 'No values here' } });
        check('removing a {value} is refused', missing.status === 400 && /must keep/.test(missing.json?.Message || ''), missing.json?.Message);
        const extra = await call('PUT', '/app-texts/admin', ADMIN, { Texts: { [plain.key]: 'Hello {name}' } });
        check('adding a {value} to a text without one is refused', extra.status === 400, extra.json?.Message);
        const moved = slotted.default.replace(/^/, 'Now: ');
        const ok = await call('PUT', '/app-texts/admin', ADMIN, { Texts: { [slotted.key]: moved } });
        check('rewording around the {values} is fine', ok.json?.Status === 1, ok.json?.Message);
        check('unknown key refused', (await call('PUT', '/app-texts/admin', ADMIN, { Texts: { 'nope.nope': 'x' } })).status === 400);
        check('too long refused', (await call('PUT', '/app-texts/admin', ADMIN, { Texts: { [plain.key]: 'x'.repeat(2001) } })).status === 400);

        // Back to the app's own text.
        await call('PUT', '/app-texts/admin', ADMIN, { Texts: { [plain.key]: '', [slotted.key]: slotted.default } });
        const rows = await q('SELECT TextKey FROM AppTexts WHERE TextKey IN (?, ?)', [plain.key, slotted.key]);
        check('empty or same-as-built-in removes the change', rows.length === 0, rows.length);
        const app2 = await call('GET', '/app-texts');
        check('app no longer gets them', !(plain.key in (app2.json?.Texts || {})) && !(slotted.key in (app2.json?.Texts || {})));

        // WhatsApp answer in notification preferences.
        userId = (await q('INSERT INTO Users SET ?', [{ FirstName: 'WA', LastName: 'Test', MobileNumber: `6008${String(Date.now()).slice(-6)}`, Status: 1, CreatedAt: new Date() }])).insertId;
        const USER = `bearer ${sign({ UserID: userId })}`;
        const p0 = await call('GET', '/users/notification-preferences', USER);
        check('WhatsApp: not asked yet = null', p0.json?.Status === 1 && p0.json.WhatsApp === null, JSON.stringify(p0.json));
        await call('PUT', '/users/notification-preferences', USER, { WhatsApp: true });
        const p1 = await call('GET', '/users/notification-preferences', USER);
        const [u1] = await q('SELECT WhatsAppConsent, WhatsAppConsentAt FROM Users WHERE UserID = ?', [userId]);
        check('WhatsApp: yes is saved with the time', p1.json.WhatsApp === true && u1.WhatsAppConsent === 1 && !!u1.WhatsAppConsentAt);
        await call('PUT', '/users/notification-preferences', USER, { WhatsApp: false });
        const p2 = await call('GET', '/users/notification-preferences', USER);
        check('WhatsApp: no is saved, other settings untouched', p2.json.WhatsApp === false && p2.json.OrderUpdates === true, JSON.stringify(p2.json));
        const bad = await call('PUT', '/users/notification-preferences', USER, { WhatsApp: 'yes' });
        check('WhatsApp: only true/false accepted', bad.status === 400);
    } catch (e) {
        check('no crash', false, e.stack);
    } finally {
        await q('DELETE FROM AppTexts WHERE TextKey IN (?, ?)', [plain.key, slotted.key]);
        for (const r of before) await q('INSERT INTO AppTexts (TextKey, Value, UpdatedBy) VALUES (?, ?, ?)', [r.TextKey, r.Value, r.UpdatedBy]);
        if (userId) await q('DELETE FROM Users WHERE UserID = ?', [userId]);
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
