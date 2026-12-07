const express = require('express');
const router = express.Router();
const C = require('../controllers/ScheduledNotifications');
const util = require('../utils/utils');

const admin = util.authenticate.adminAuthenticate;

router
    .get('/admin', admin, C.list)
    .post('/admin', admin, C.create)
    .post('/admin/preview', admin, C.preview)
    .post('/admin/test', admin, C.sendTest)
    .put('/admin/:id', admin, C.update)
    .put('/admin/:id/status', admin, C.setStatus)
    .delete('/admin/:id', admin, C.remove);

module.exports = router;
