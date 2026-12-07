// App texts: the customer app downloads the admin's changes; the admin edits them.
const AppTexts = require('../services/AppTexts');

module.exports = {
    // Public (the app asks before sign-in too). Only changed texts; the app has the rest built in.
    forApp: async (req, resp) => {
        try {
            const { texts, version } = await AppTexts.changed();
            resp.set('Cache-Control', 'public, max-age=60');
            if (req.query.v && req.query.v === version) return resp.json({ Status: 1, Version: version, Same: true });
            return resp.json({ Status: 1, Version: version, Texts: texts });
        } catch (e) {
            // The app keeps its built-in texts.
            return resp.json({ Status: 1, Version: '0', Texts: {} });
        }
    },

    adminList: async (req, resp) => {
        try {
            return resp.json({ Status: 1, ...(await AppTexts.forAdmin()) });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not load the app texts' });
        }
    },

    adminSave: async (req, resp) => {
        try {
            const error = await AppTexts.save((req.body || {}).Texts, req.AdminID);
            if (error) return resp.status(400).json({ Status: 0, Message: error });
            return resp.json({ Status: 1, Message: 'Saved. The app shows it the next time it opens.' });
        } catch (e) {
            return resp.status(500).json({ Status: 0, Message: 'Could not save the texts' });
        }
    },
};
