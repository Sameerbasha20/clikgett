// One phone = one account for pushes (no duplicate broadcasts).
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_push_token_dedupe.js
require('dotenv').config();
const jwt = require('jsonwebtoken');
const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
const sign = (p) => jwt.sign(p, process.env.SECRET_KEY, { expiresIn: 600 });
const pool = require('../utils/db');
require('./testDatabaseGuard')();
const migration = require('../migrations/push_token_dedupe_migration');

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };

(async () => {
    const stamp = String(Date.now() % 100000).padStart(5, '0');
    const token = `test-token-${stamp}`;
    const ids = [];
    try {
        for (const [i, when] of [[1, '2026-01-01 10:00:00'], [2, '2026-03-01 10:00:00'], [3, '2026-02-01 10:00:00']]) {
            ids.push((await q('INSERT INTO Users SET ?', [{ FirstName: 'Push', LastName: `T${i}`, MobileNumber: `6006${stamp}${i}`, FCMToken: token, CreatedAt: new Date() }])).insertId);
            await q('UPDATE Users SET UpdatedAt = ? WHERE UserID = ?', [when, ids[ids.length - 1]]);
        }
        await migration.run();
        const rows = await q('SELECT UserID, FCMToken FROM Users WHERE UserID IN (?) ORDER BY UserID', [ids]);
        const holders = rows.filter((r) => r.FCMToken === token).map((r) => r.UserID);
        check('cleanup keeps the token only on the latest account', holders.length === 1 && holders[0] === ids[1], `holders ${holders}`);

        // The app saves its token on the account now logged in (PUT /users/update): the others lose it.
        const r = await fetch(`${BASE}/users/update`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', authorization: `bearer ${sign({ UserID: ids[2] })}` },
            body: JSON.stringify({ FCMToken: token }),
        });
        const after = await q('SELECT UserID FROM Users WHERE FCMToken = ?', [token]);
        check('saving the token on another account takes it off the old one', r.status === 200 && after.length === 1 && after[0].UserID === ids[2],
            `status ${r.status}, holders ${after.map((x) => x.UserID)}`);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        for (const id of ids) await q('DELETE FROM Users WHERE UserID = ?', [id]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
