// Admin: scheduled push notifications (services/ScheduledPushes.js).
const pool = require('../utils/db');
const media = require('../utils/media');
const Audience = require('../services/Audience');
const S = require('../services/ScheduledPushes');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const shape = (r) => ({
    ...r,
    SendDate: r.SendDate ? S.dateText(r.SendDate) : null,
    StartDate: r.StartDate ? S.dateText(r.StartDate) : null,
    EndDate: r.EndDate ? S.dateText(r.EndDate) : null,
    Days: r.Days ? r.Days.split(',').map(Number) : [],
    Audience: Audience.parse(r.AudienceJson),
    AudienceText: Audience.describe(r.AudienceJson),
    WhenText: S.describeWhen(r),
    NextSend: S.nextSend(r),
});

module.exports = {
    list: async (req, resp) => {
        try {
            const rows = await queryAsync(`SELECT * FROM ScheduledNotifications WHERE Status <> ${S.DELETED} ORDER BY Status = ${S.DONE}, ID DESC`);
            return resp.json({ Status: 1, Schedules: rows.map(shape) });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not load the schedules' });
        }
    },

    create: async (req, resp) => {
        try {
            const v = S.fromAdmin(req.body || {}, media, req);
            if (v.error) return resp.status(400).json({ Status: 0, Message: v.error });
            const r = await queryAsync('INSERT INTO ScheduledNotifications SET ?', [{ ...v.values, Status: S.ACTIVE, CreatedBy: req.AdminID || null }]);
            return resp.json({ Status: 1, Message: 'Scheduled', ID: r.insertId });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not save the schedule' });
        }
    },

    update: async (req, resp) => {
        try {
            const id = Number(req.params.id);
            const [row] = await queryAsync(`SELECT * FROM ScheduledNotifications WHERE ID = ? AND Status <> ${S.DELETED}`, [id]);
            if (!row) return resp.status(404).json({ Status: 0, Message: 'Schedule not found' });
            const v = S.fromAdmin(req.body || {}, media, req);
            if (v.error) return resp.status(400).json({ Status: 0, Message: v.error });
            // Editing a sent one-time schedule turns it back on for the new date.
            const status = row.Status === S.DONE ? S.ACTIVE : row.Status;
            await queryAsync('UPDATE ScheduledNotifications SET ?, LastSentKey = IF(?, NULL, LastSentKey) WHERE ID = ?',
                [{ ...v.values, Status: status }, row.Status === S.DONE ? 1 : 0, id]);
            return resp.json({ Status: 1, Message: 'Schedule saved' });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not save the schedule' });
        }
    },

    setStatus: async (req, resp) => {
        try {
            const on = !!(req.body || {}).Active;
            const r = await queryAsync(`UPDATE ScheduledNotifications SET Status = ? WHERE ID = ? AND Status IN (${S.ACTIVE}, ${S.PAUSED})`,
                [on ? S.ACTIVE : S.PAUSED, Number(req.params.id)]);
            if (!r.affectedRows) return resp.status(404).json({ Status: 0, Message: 'Schedule not found' });
            return resp.json({ Status: 1, Message: on ? 'Schedule on' : 'Schedule paused' });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not change the schedule' });
        }
    },

    remove: async (req, resp) => {
        try {
            await queryAsync(`UPDATE ScheduledNotifications SET Status = ${S.DELETED} WHERE ID = ?`, [Number(req.params.id)]);
            return resp.json({ Status: 1, Message: 'Schedule deleted' });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not delete the schedule' });
        }
    },

    /** How many customers a schedule would reach now (for the form). */
    preview: async (req, resp) => {
        try {
            const n = Audience.normalize((req.body || {}).Audience || {});
            if (n.error) return resp.status(400).json({ Status: 0, Message: n.error });
            const ids = await S.recipients(Audience.isEveryone(n.audience) ? null : n.audience);
            return resp.json({ Status: 1, Customers: ids.length });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not count the customers' });
        }
    },

    /** Send a schedule's message now to one test mobile number only. */
    sendTest: async (req, resp) => {
        try {
            const mobile = String((req.body || {}).TestMobile || '').replace(/\D/g, '').slice(-10);
            if (!/^[6-9]\d{9}$/.test(mobile)) return resp.status(400).json({ Status: 0, Message: 'Enter a valid 10-digit mobile number for the test' });
            const v = S.fromAdmin({ ...(req.body || {}), RepeatType: 'daily', SendTime: '00:00' }, media, req);
            if (v.error) return resp.status(400).json({ Status: 0, Message: v.error });
            const users = await queryAsync('SELECT UserID FROM Users WHERE RIGHT(MobileNumber, 10) = ?', [mobile]);
            if (!users.length) return resp.status(404).json({ Status: 0, Message: 'No customer account uses that mobile number' });
            await S.send(v.values, users.map((u) => u.UserID));
            return resp.json({ Status: 1, Message: `Test sent to ${mobile}. Check that phone.` });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not send the test' });
        }
    },
};
