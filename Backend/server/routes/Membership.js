const express = require('express');
const router = express.Router();
const MembershipController = require('../controllers/Membership');
const util = require('../utils/utils');

router
    .get('/plans', util.authenticate.adminAuthenticate, MembershipController.getPlans)
    .post('/plans/save', util.authenticate.adminAuthenticate, MembershipController.savePlan)
    .post('/plans/delete', util.authenticate.adminAuthenticate, MembershipController.deletePlan)
    .post('/members/grant', util.authenticate.adminAuthenticate, MembershipController.grantMember)
    .post('/members/extend', util.authenticate.adminAuthenticate, MembershipController.extendMember)
    .post('/members/cancel', util.authenticate.adminAuthenticate, MembershipController.cancelMember)
    .get('/plans/:planId/category-discounts', util.authenticate.adminAuthenticate, MembershipController.getCategoryDiscounts)
    .post('/category-discounts/save', util.authenticate.adminAuthenticate, MembershipController.saveCategoryDiscount)
    .post('/category-discounts/delete', util.authenticate.adminAuthenticate, MembershipController.deleteCategoryDiscount)
    .get('/members', util.authenticate.adminAuthenticate, MembershipController.getMembers)
    .get('/product/:productId', util.authenticate.adminAuthenticate, MembershipController.getProductPricing)
    .post('/product/save', util.authenticate.adminAuthenticate, MembershipController.saveProductPricing)
    .post('/product/delete', util.authenticate.adminAuthenticate, MembershipController.deleteProductPricing);

module.exports = router;
