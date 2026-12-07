// Scheduled push notifications (services/ScheduledPushes.js). Nothing is sent to Firebase: the
// sender is replaced by a recorder.
//   node server/tests/test_scheduled_pushes.js
require('dotenv').config();
const pool = require('../utils/db');
require('./testDatabaseGuard')();
const S = require('../services/ScheduledPushes');
const CommonController = require('../controllers/CommonController');

const q = (sql, params = []) => new Promise((res, rej) => pool.query(sql, params, (e, r) => (e ? rej(e) : res(r))));
const results = [];
const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
const media = { toStoredUrl: (u) => u, publicUrl: (u) => u };
// 2026-12-07 is a Monday. 03:30 UTC = 09:00 India time.
const at = (iso) => new Date(iso);

(async () => {
    const stamp = String(Date.now() % 100000).padStart(5, '0');
    const sent = [];
    const original = CommonController.Send_Notification;
    CommonController.Send_Notification = async (body, userId) => { sent.push({ body, userId }); return 1; };
    const users = [];
    const schedules = [];
    try {
        const mon9 = S.istParts(at('2026-12-07T03:30:00Z'));
        check('India time: Monday 09:00', mon9.date === '2026-12-07' && mon9.minutes === 540 && mon9.weekday === 1, JSON.stringify(mon9));

        const weekly = { Status: 1, RepeatType: 'weekly', Days: '1,3', SendTime: '09:00', LastSentKey: null };
        check('weekly: due on a chosen day at the time', S.dueKey(weekly, mon9) === '2026-12-07 09:00');
        check('weekly: 20 minutes late still sends', S.dueKey(weekly, S.istParts(at('2026-12-07T03:50:00Z'))) === '2026-12-07 09:00');
        check('weekly: more than 30 minutes late is skipped', S.dueKey(weekly, S.istParts(at('2026-12-07T04:10:00Z'))) === null);
        check('weekly: not before the time', S.dueKey(weekly, S.istParts(at('2026-12-07T03:29:00Z'))) === null);
        check('weekly: not on other days', S.dueKey(weekly, S.istParts(at('2026-12-08T03:30:00Z'))) === null);
        check('weekly: not twice for the same day', S.dueKey({ ...weekly, LastSentKey: '2026-12-07 09:00' }, mon9) === null);
        check('paused never sends', S.dueKey({ ...weekly, Status: 0 }, mon9) === null);
        check('daily with an end date', S.dueKey({ Status: 1, RepeatType: 'daily', SendTime: '09:00', EndDate: '2026-12-06' }, mon9) === null
            && S.dueKey({ Status: 1, RepeatType: 'daily', SendTime: '09:00', EndDate: '2026-12-07' }, mon9) === '2026-12-07 09:00');
        check('once: only on its date', S.dueKey({ Status: 1, RepeatType: 'once', SendDate: '2026-12-07', SendTime: '09:00' }, mon9) === '2026-12-07 09:00'
            && S.dueKey({ Status: 1, RepeatType: 'once', SendDate: '2026-12-08', SendTime: '09:00' }, mon9) === null);
        check('next send after Monday 09:00 sent = Wednesday', S.nextSend({ ...weekly, LastSentKey: '2026-12-07 09:00' }, at('2026-12-07T03:31:00Z')) === '2026-12-09 09:00');
        check('describe', S.describeWhen(weekly) === 'Every Mon, Wed at 09:00');

        check('admin: no week day refused', !!S.fromAdmin({ Title: 'a', Message: 'b', RepeatType: 'weekly', SendTime: '09:00', Days: [] }, media).error);
        check('admin: bad time refused', !!S.fromAdmin({ Title: 'a', Message: 'b', RepeatType: 'daily', SendTime: '9am' }, media).error);
        check('admin: past one-time date refused', !!S.fromAdmin({ Title: 'a', Message: 'b', RepeatType: 'once', SendDate: '2020-01-01', SendTime: '09:00' }, media).error);
        const ok = S.fromAdmin({ Title: 'Fresh', Message: 'Veg', RepeatType: 'weekly', SendTime: '09:00', Days: [3, 1, 1], Audience: { MaxOrders: 0 } }, media);
        check('admin: valid weekly saved clean', !ok.error && ok.values.Days === '1,3' && ok.values.AudienceJson === '{"MaxOrders":0}', JSON.stringify(ok));

        // Real check against the database: Monday 09:00 schedule for one chosen customer.
        for (const i of [1, 2]) {
            users.push((await q('INSERT INTO Users SET ?', [{ FirstName: 'Sched', LastName: `T${i}`, MobileNumber: `6007${stamp}${i}`, FCMToken: `sched-token-${stamp}-${i}`, Status: 1, CreatedAt: new Date() }])).insertId);
        }
        schedules.push((await q('INSERT INTO ScheduledNotifications SET ?', [{
            Title: `Test ${stamp}`, Message: 'Hello', RepeatType: 'weekly', Days: '1', SendTime: '09:00', Status: 1,
            AudienceJson: JSON.stringify({ Mobiles: [`6007${stamp}1`] }),
        }])).insertId);
        schedules.push((await q('INSERT INTO ScheduledNotifications SET ?', [{
            Title: `Once ${stamp}`, Message: 'Hi', RepeatType: 'once', SendDate: '2026-12-07', SendTime: '09:00', Status: 1,
            AudienceJson: JSON.stringify({ Mobiles: [`6007${stamp}2`] }),
        }])).insertId);

        const first = await S.tick(at('2026-12-07T03:31:00Z'));
        const mine = first.filter((d) => schedules.includes(d.ID));
        check('tick: both schedules sent once', mine.length === 2 && mine.every((d) => d.sent === 1), JSON.stringify(mine));
        check('tick: only the chosen customer got the weekly one',
            sent.filter((x) => x.body.Title === `Test ${stamp}`).map((x) => x.userId).join() === String(users[0]));
        const again = (await S.tick(at('2026-12-07T03:32:00Z'))).filter((d) => schedules.includes(d.ID));
        check('tick: the next minute sends nothing again', again.length === 0);
        const [onceRow] = await q('SELECT Status, TotalSent FROM ScheduledNotifications WHERE ID = ?', [schedules[1]]);
        check('one-time schedule is marked sent', onceRow.Status === S.DONE && onceRow.TotalSent === 1);
    } catch (e) {
        console.error(e);
        results.push(false);
    } finally {
        CommonController.Send_Notification = original;
        for (const id of schedules) await q('DELETE FROM ScheduledNotifications WHERE ID = ?', [id]).catch(() => {});
        for (const id of users) await q('DELETE FROM Users WHERE UserID = ?', [id]).catch(() => {});
        const passed = results.filter(Boolean).length;
        console.log(`\n${passed}/${results.length} passed`);
        pool.end();
        process.exit(passed === results.length ? 0 : 1);
    }
})();
