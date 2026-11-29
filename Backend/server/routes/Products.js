const productcontroller=require("../controllers/Products")
const express = require('express'); 
const router = express.Router();
const util=require("../utils/utils")



router

.get('/list',util.authenticate.optionalUserAuthenticate,productcontroller.productsbyCategory_subcategory)


.get('/bulk-deals',util.authenticate.optionalUserAuthenticate,productcontroller.bulkDeals)
.get('/previously-bought',util.authenticate.optionalUserAuthenticate,productcontroller.previouslyBought)
.get('/detail/:ProductID',util.authenticate.optionalUserAuthenticate,productcontroller.productsby_ProductID)

// Empty search (/products/search/): the app re-runs the last search after a cart change, and the
// search text is empty when the product was opened from a suggestion. Answer with no results
// instead of 404, which the app showed as an "Error" pop-up.
.get('/search', (req, resp) => resp.json({ Status: 1, Products: [] }))
.get('/search/:SearchString',util.authenticate.optionalUserAuthenticate,productcontroller.searchProduct)
.get('/suggestions',util.authenticate.optionalUserAuthenticate,productcontroller.searchSuggestions)
.get('/suggestions/:query',util.authenticate.optionalUserAuthenticate,productcontroller.searchSuggestions)
.delete('/search-history',util.authenticate.optionalUserAuthenticate,productcontroller.clearSearchHistory)




.get('/recommendedproducts',util.authenticate.optionalUserAuthenticate,productcontroller.RecommendedProducts_User)

.get('/youmaylikeit',util.authenticate.optionalUserAuthenticate,productcontroller.YouMayLikeIt_Products)

.get('/similar/:ProductID', util.authenticate.optionalUserAuthenticate, productcontroller.similarProducts)

module.exports=router





