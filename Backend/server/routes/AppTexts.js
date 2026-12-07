const express = require('express');
const router = express.Router();
const C = require('../controllers/AppTexts');
const util = require('../utils/utils');

router
    .get('/', C.forApp)
    .get('/admin', util.authenticate.adminAuthenticate, C.adminList)
    .put('/admin', util.authenticate.adminAuthenticate, C.adminSave);

module.exports = router;
