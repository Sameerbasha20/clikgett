const express = require('express'); 
const mysql=require('mysql');
require('dotenv').config()
var moment = require('moment'); 
var fs = require('fs')
const CommonController = require("../controllers/CommonController");

const pool = require('../utils/db');

// Expiry date of a pack as 'YYYY-MM-DD' (accepts a date string, an ISO string or a Date from the DB).
// Placeholder dates (0000-00-00 in the DB reads back as 1899-11-30) count as "no expiry".
const expiryDay = (v) => {
    if (v === undefined || v === null || v === '') return null;
    let day;
    if (v instanceof Date) day = isNaN(v) ? 'invalid' : moment.utc(v).format('YYYY-MM-DD');
    else {
        const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v).trim());
        day = m && moment(m[1], 'YYYY-MM-DD', true).isValid() ? m[1] : (/^0000-00-00/.test(String(v).trim()) ? null : 'invalid');
    }
    return day && day !== 'invalid' && day < '1901-01-01' ? null : day;
};
// Optional shelf life text of a pack (e.g. "6 months"); empty means none.
const shelfLifeValue = (v) => {
    const t = String(v === undefined || v === null ? '' : v).trim().slice(0, 40);
    return t || null;
};

// A new or changed expiry date can't be in the past (India time). An unchanged one is kept as it is,
// so packs that already expired can still be edited.
const expiryError = (value, current) => {
    const day = expiryDay(value);
    if (day === null) return null;
    if (day === 'invalid') return 'Expiry date is not a valid date';
    if (day === expiryDay(current)) return null;
    if (day < moment().utcOffset(330).format('YYYY-MM-DD')) return 'Expiry date cannot be in the past';
    return null;
};

const s3 = require('../utils/s3');


// const category_s3 = "http://clikgett-media.local/Categories/"
// const Products_s3="http://clikgett-media.local/Products/"


const categories_s3="http://clikgett-media.local/Categories/"

const Products_s3="http://clikgett-media.local/Products/"

const subcategories_s3="http://clikgett-media.local/SubCategories/"


const adminproductcontroller={

    getproductsbycategoryID : async (req, resp, next) => {
        let query; // per-request (were implicit globals)
        try{
                query="select P.*,C.CategoryName,S.SubCategoryName from Products P inner join Categories C on C.CategoryID=P.CategoryID inner join \
                SubCategories S on P.SubCategoryID=S.SubCategoryID\
                where " + (req.query.CategoryID ? ("P.CategoryID=" + pool.escape(req.query.CategoryID) + " and ") : "") + "P.Status!=0 and P.Type=1 order by P.ProductName asc"
                
                let results = await CommonController.products(query); 
                resp.json({"Status":1,"Products":results})
        }
        catch(e){
            console.log(e)
            return resp.json({"Status":0,"Message":'error'})
        }
    },


    Kits : async (req, resp, next) => {
        let results; // per-request (were implicit globals)
        try{

                results=await getkits()  
                console.log(results,'results')
                
                if (results.length>0){
                        for (var j = 0; j < results.length; j++){

                                if(results[j].ImageUrl!="NA"){
                                    results[j].ImageUrl = Products_s3+results[j].ImageUrl}

                                
                            }
                        return resp.json({"Status":1,"Products":results})
                    }
                else{
                        return resp.json({"Status":1,"Products":[]})
                    }
    
            
        }
        catch(e){
            
            
            console.log(e)
            return resp.json({"Status":0,"Message":'error'})
        }
    },

    searchProduct : async (req, resp, next) => {
        let query; // per-request (were implicit globals)
        try{
                console.log('search product')
                const words = String(req.params.SearchString || '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
                if (!words.length) return resp.json({ "Status": 1, "Products": [], "Product": [], "data": [] });
                const match = words.map((w) => {
                    const like = pool.escape('%' + w + '%');
                    return `(P.ProductName LIKE ${like} OR IFNULL(P.SearchKeywords, '') LIKE ${like})`;
                }).join(' AND ');
                query = `select P.*, C.CategoryName, S.SubCategoryName from Products P
                           left join Categories C on C.CategoryID = P.CategoryID
                           left join SubCategories S on S.SubCategoryID = P.SubCategoryID
                          WHERE P.Status != 0 and ${match} order by P.ProductName asc limit 200`
                // With variants (prices, stock): photo-order proposals price lines from them.
                let results = await CommonController.getproducts(query);
                // Callers read Products, Product (photo orders) or data (product requests).
                resp.json({ "Status": 1, "Products": results, "Product": results, "data": results })
        }
        catch(e){
            console.log(e)
            return resp.json({"Status":0,"Message":'error'})
        }
    },

    getproductsbyproductid : async (req, resp, next) => {
        let query; // per-request (were implicit globals)
        try{

                query = "select P.*,C.CategoryName,S.SubCategoryName from Products P inner join Categories C on C.CategoryID=P.CategoryID inner join \
                SubCategories S on P.SubCategoryID=S.SubCategoryID\
                where P.ProductID="+pool.escape(req.params.ProductID)+" and P.Status!=0"

                let results = await CommonController.getproducts(query); 
                if (results.length>0){
                        resp.json({"Status":1,"Products":results[0]})
                    }
                else{
                        resp.json({"Status":1,"Products":{}})
                    }
        }
        catch(e){
            
            
            console.log(e)
            return resp.json({"Status":0,"Message":'error'})
        }
    },
    
    addproduct : async (req, resp, next) => {
        let ProductID, addvariant_product, body, imageupload, product; // per-request (were implicit globals)
        try {

            body=req.body 
            for (const v of (Array.isArray(body.ProductVariants) ? body.ProductVariants : [])) {
                const expiryProblem = expiryError(v.ExpiryDate, null);
                if (expiryProblem) return resp.status(400).json({ "Status": 0, "Message": expiryProblem });
            }
            
            product=await createproduct(body)
            if(product == 2)
                return resp.json({'Status':0,"Message":"SubCategory doesnot exists"})
            console.log(product)   
            
            if(body.ProductVariants.length>0){
                    addvariant_product = await addvariantsfromproducts(product,body.ProductVariants)}
                    

            ProductID=product['ID']
            if(body.ImageUrl != null || body.ImageUrl != undefined){
                    imageupload = await convertimage(ProductID,body.ImageUrl)
                    if (imageupload == -1){
                                console.log("error in adding product image")}
                        }                   
                

            return resp.json({'Status':1,"Message":"Product Added Successfully", "ProductID": ProductID})
            
        }
        catch (err) {
            console.log("exception in adding Product ", err);
            return resp.status(500).json({ "Status": 0, "Message": "Error in adding Product" });
        }
    },

    updateproduct : async (req, resp, next) => {
        let Body, CategoryID, Description, ProductID, ProductImages, ProductName, Status, SubCategoryID, categorycheck, imageupload, queryString, subcategorycheck; // per-request (were implicit globals)
        try {
            Body=req.body
            console.log(Body,'Body')
            // getproduct=await productsbyproductid(req.params.ProductID)
            // if (getproduct.length == 0){
            //     return resp.json({ "Status": 0, "Message": "product not found" });}

             
            if (Body.ProductName != null || Body.ProductName != undefined)
            ProductName = "ProductName=" + pool.escape(Body.ProductName) + ",";
            else
            ProductName = "ProductName = ProductName,";

            if (Body.Description != null || Body.Description != undefined)
            Description = "Description=" + pool.escape(Body.Description) + ",";
            else
            Description = "Description = Description,";


            if (Body.ProductImages != null || Body.ProductImages != undefined){
                ProductImages = "ProductImages=" + pool.escape(JSON.stringify(Body.ProductImages)) + ",";
            }
                else{
                    ProductImages = "ProductImages = ProductImages,";
                }

            if(Body.ImageUrl != null || Body.ImageUrl != undefined){
                ProductID=req.params.ProductID

                imageupload = await convertimage(ProductID,Body.ImageUrl)
                if (imageupload == -1){
                                console.log("error in updating product image")
                            }
                
                }

            if (Body.CategoryID != null || Body.CategoryID != undefined){

                categorycheck = await getcategoryid(Body.CategoryID)
                if( categorycheck.length == 0 ){
                    return resp.json({'Status':0,"Message":'Category not found'})} 

                CategoryID = "CategoryID=" + pool.escape(Body.CategoryID)+",";}
                
            else{
                CategoryID = "CategoryID = CategoryID,";}

            if (Body.SubCategoryID != null || Body.SubCategoryID != undefined){

                subcategorycheck = await getsubcategoryid(Body.SubCategoryID)
                if(subcategorycheck.length == 0){
                    return resp.json({'Status':0,"Message":'Sub Category not found'})} 

                    SubCategoryID = "SubCategoryID=" + pool.escape(Body.SubCategoryID)+",";}
                
            else{
                    SubCategoryID = "SubCategoryID = SubCategoryID,";}

            if (Body.Status != null || Body.Status != undefined)
            Status = "Status=" + pool.escape(Body.Status) + "";
            else
            Status = "Status = Status";

            const Keywords = Body.SearchKeywords !== undefined ? "SearchKeywords=" + pool.escape(cleanKeywords(Body.SearchKeywords)) + "," : "";
            const Chilled = Body.IsChilled !== undefined ? "IsChilled=" + (Number(Body.IsChilled) ? 1 : 0) + "," : "";
            queryString = "UPDATE Products SET " +ProductName+Description+ProductImages+CategoryID+SubCategoryID+Keywords+Chilled+Status+" WHERE ProductID=" + pool.escape(req.params.ProductID) + ";";
            console.log(queryString)
            return new Promise(function(resolve, reject) {
            pool.query(queryString, function(err, result, fields) {
                            if (err) {
                                        resp.json({ "Status": 0, "Message": "Error in updating the DB" });
                                        console.log("Error in updating the DB:" + err);
                                    }
                            else {
                                            console.log("update :" + result.affectedRows);
                                            console.log('update successful')
                                            resp.json({ "Status": 1, "Message": "Product Update Successful" });
                                    }
             });
         });
        }
        catch (err) {
            console.log("exception in updating Products ", err);
            return resp.json({ "Status": 0, "Message": "Error in updating Products" });
        }
    },

    // updateproductvariant : async (req, resp, next) => {
    //     try {
    //         Body=req.body

            
    //         variantcheck = await getvariant(req.params.VariantID)            
    //         if(variantcheck.length == 0){
    //                 return resp.json({'Status':0,"Message":'Variant not found'})}

            
    //         // if (Body.ProductID != null || Body.ProductID != undefined){
    //         //     getproduct=await productsbyproductid(Body.ProductID)                
    //         //     if (getproduct.length == 0){
    //         //             return resp.json({ "Status": 0, "Message": "product not found" });}
    //         //     }

    //         if (Body.metrictype != null || Body.metrictype != undefined)
    //         metrictype = "metrictype='" + Body.metrictype+"',";
    //         else
    //         metrictype = "metrictype = metrictype,";

    //         if (Body.metricvalue != null || Body.metricvalue != undefined)
    //         metricvalue = "metricvalue=" + Body.metricvalue+",";
    //         else
    //         metricvalue = "metricvalue = metricvalue,";

    //         if (Body.OfferPrice != null || Body.OfferPrice != undefined)
    //         OfferPrice = "OfferPrice=" + Body.OfferPrice+",";
    //         else
    //         OfferPrice = "OfferPrice = OfferPrice,";

    //         if (Body.AvailableQty != null || Body.AvailableQty != undefined)
    //         AvailableQty = "AvailableQty=" + Body.AvailableQty+",";
    //         else
    //         AvailableQty = "AvailableQty = AvailableQty,";


    //         if (Body.Price != null || Body.Price != undefined)
    //         Price = "Price=" + Body.Price
    //         else
    //         Price = "Price = Price";
            
    //         queryString = "UPDATE ProductVariants SET " +metrictype+metricvalue+OfferPrice+AvailableQty+Price+" WHERE VariantID=" + req.params.VariantID + ";";
    //         console.log(queryString)
    //         return new Promise(function(resolve, reject) {
    //         pool.query(queryString, function(err, result, fields) {
    //                         if (err) {
                                
    //                                     resp.json({ "Status": 0, "Message": "Error in updating the DB" });
    //                                     console.log("Error in updating the DB:" + err);
                                
    //                                 }
    //                         else {
    //                                 console.log("update :" + result.affectedRows);
    //                                 if (result.affectedRows > 0) {
    //                                         console.log('update successful')
    //                                         resp.json({ "Status": 1, "Message": "Product Variant Update Successful" });
    //                                 }
    //                                 else {
    //                                         console.log("Product Variant update failed",err,queryString);
    //                                         resp.json({ "Status": 0, "Message": "No changes to update" });
                                    
    //                                 }
                    
    //                                 }
    //          });
    //      });
    //     }
    //     catch (err) {
    //         console.log("exception in updating ProductVariants ", err);
    //         return resp.status(500).json({ "Status": 0, "Message": "Error in updating ProductVariants" });
    //     }
    // },

        //NEWCODE
    updateproductvariant: async (req, resp, next) => {
        try {
            const Body = req.body;
            const VariantID = req.params.VariantID;
    
            // Check if the variant exists
            const variantcheck = await getvariant(VariantID);
            if (variantcheck.length == 0) {
                return resp.json({ 'Status': 0, "Message": 'Variant not found' });
            }
    
            let updates = [];
            let params = [];
            const current = variantcheck[0] || {};
            const nextPrice = Body.Price !== undefined && Body.Price !== null && Body.Price !== '' ? parseFloat(Body.Price) : parseFloat(current.Price);
            const nextOffer = Body.OfferPrice !== undefined && Body.OfferPrice !== null && Body.OfferPrice !== '' ? parseFloat(Body.OfferPrice) : parseFloat(current.OfferPrice);
            if ((Body.Price !== undefined || Body.OfferPrice !== undefined) && nextOffer > nextPrice) {
                return resp.status(400).json({ 'Status': 0, "Message": "Offer price cannot be more than the price (MRP)" });
            }
            // Variant status: 1 = active, anything else = hidden from customers.
            const nextStatus = Body.status !== undefined ? Body.status : Body.Status;
            if (nextStatus !== undefined && nextStatus !== null && nextStatus !== '') {
                updates.push("status = ?");
                params.push(parseInt(nextStatus, 10) === 1 ? 1 : 0);
            }
            if (Body.ClearExpiry === true || Body.ClearExpiry === 1 || Body.ClearExpiry === '1') {
                updates.push("ExpiryDate = NULL");
            }

            if (Body.metrictype !== undefined && Body.metrictype !== null) {
                updates.push("metrictype = ?");
                params.push(Body.metrictype);
            }
            if (Body.metricvalue !== undefined && Body.metricvalue !== null) {
                updates.push("metricvalue = ?");
                params.push(Body.metricvalue);
            }
            if (Body.OfferPrice !== undefined && Body.OfferPrice !== null) {
                updates.push("OfferPrice = ?");
                params.push(Body.OfferPrice);
            }
            if (Body.AvailableQty !== undefined && Body.AvailableQty !== null) {
                updates.push("AvailableQty = ?");
                params.push(Body.AvailableQty);
            }
            if (Body.Price !== undefined && Body.Price !== null) {
                updates.push("Price = ?");
                params.push(Body.Price);
            }
            // Empty / null leaves the saved expiry as it is (the admin forms send null when they don't show it).
            if (expiryDay(Body.ExpiryDate) !== null) {
                const expiryProblem = expiryError(Body.ExpiryDate, variantcheck[0] && variantcheck[0].ExpiryDate);
                if (expiryProblem) return resp.status(400).json({ 'Status': 0, "Message": expiryProblem });
                updates.push("ExpiryDate = ?");
                params.push(expiryDay(Body.ExpiryDate));
            }
            if (Body.ShelfLife !== undefined) {
                updates.push("ShelfLife = ?");
                params.push(shelfLifeValue(Body.ShelfLife));
            }
            if (Body.maxQty === '') {
                updates.push("maxQty = NULL"); // the pack form sends empty for "no limit"
            } else if (Body.maxQty !== undefined && Body.maxQty !== null) {
                updates.push("maxQty = ?");
                params.push(Body.maxQty);
            }
            if (Body.Buy2Price !== undefined && Body.Buy2Price !== null && Body.Buy2Price !== '') {
                updates.push("Buy2Price = ?");
                params.push(parseFloat(Body.Buy2Price));
            } else if (Body.Buy2Price === '' || Body.Buy2Price === null) {
                updates.push("Buy2Price = NULL"); // the pack form sends empty to remove it
            }

            if (updates.length === 0) {
                return resp.json({ "Status": 1, "Message": "No changes to update" });
            }

            params.push(VariantID);
            const queryString = `UPDATE ProductVariants SET ${updates.join(', ')} WHERE VariantID = ?`;

            pool.query(queryString, params, function (err, result) {
                if (err) {
                    console.log("Error in updating ProductVariants DB:", err);
                    return resp.json({ "Status": 0, "Message": "Error in updating the DB" });
                }
                return resp.json({ "Status": 1, "Message": "Product Variant Update Successful" });
            });
        } catch (err) {
            console.log("exception in updating ProductVariants:", err);
            return resp.status(500).json({ "Status": 0, "Message": "Error in updating ProductVariants" });
        }
    },

    deleteproduct : async (req, resp, next) => {
        let productdelete; // per-request (were implicit globals)
        try {
            console.log('delete products')
            // getproduct=await productsbyproductid(req.params.ProductID)
            
            // if (getproduct.length == 0){
            //     return resp.json({ "Status": 0, "Message": "product not found" });}

            

            productdelete=await deleteproduct(req.params.ProductID)          
            if (productdelete==0){
                resp.json({ "Status": 0, "Message": "Error in deleting product" });}

            return resp.json({ "Status": 1, "Message": "Product deleted successfully" });
        
        }
        catch (err) {
            console.log("exception in deleting products ", err);
            return resp.status(500).json({ "Status": 0, "Message": "Error in deleting products" });
        }
    },

    deletingvariant : async (req, resp, next) => {
        let getproductvariant, variantdelete; // per-request (were implicit globals)
        try {
            getproductvariant=await variantby_variantid(req.params.VariantID)
            if (getproductvariant== -1){
                return resp.json({ "Status": 0, "Message": "error in getting variants" });}
         
            else if (getproductvariant==0){
                return resp.json({ "Status": 0, "Message": "product variant not found" });}
         
            variantdelete=await deletevariants_variantid(req.params.VariantID)
            if (variantdelete==0){
                return resp.json({ "Status": 0, "Message": "Error in deleting variants" });}
                    
            
            return resp.json({ "Status": 1, "Message": "Variant deleted successfully" });
        
        }
        catch (err) {
            console.log("exception in deleting variants ", err);
            return resp.status(500).json({ "Status": 0, "Message": "Error in deleting variants" });
        }
    },

    // addvariant : async (req, resp, next) => {
    //     try {

    //         body=req.body 
            

                                        
    //         let InsertVariants = {ProductID: body.ProductID,metrictype: body.metrictype,status:1,metricvalue:body.metricvalue,
    //             Price:body.Price,AvailableQty:body.AvailableQty,OfferPrice:body.OfferPrice}

    //         let sql = "INSERT INTO ProductVariants set ?";

    //         pool.query(sql, InsertVariants, (err, results) => {
    //                     if(err){
    //                             return resp.json({ "Status": 0, "Message": "Error in adding Variant" });}

    //                     if (results.affectedRows === 1) {
    //                             return resp.json({'Status':1,"Message":"Product Variant Added Successfully"})}

    //                     else {
    //                             console.log("error in adding Variant", results.affectedRows);
    //                             return resp.json({ "Status": 0, "Message": "Error in adding Variant" });}
                                                                    
    //                 }) 
            
    //     }
    //     catch (err) {
    //         console.log("exception in adding Product Variant", err);
    //         return resp.status(500).json({ "Status": 0, "Message": "Error in adding Product Variant" });
    //     }
    // },

    //NEWCODE
    addvariant : async (req, resp, next) => {
        try {
            const body = req.body;
            const expiryProblem = expiryError(body.ExpiryDate, null);
            if (expiryProblem) return resp.status(400).json({ "Status": 0, "Message": expiryProblem });
            if (body.OfferPrice !== undefined && body.OfferPrice !== '' && parseFloat(body.OfferPrice) > parseFloat(body.Price)) {
                return resp.status(400).json({ "Status": 0, "Message": "Offer price cannot be more than the price (MRP)" });
            }

            // Construct the data for inserting the product variant
            let InsertVariants = {
                ProductID: body.ProductID,
                metrictype: body.metrictype,
                status: 1,
                metricvalue: body.metricvalue,
                Price: body.Price,
                AvailableQty: body.AvailableQty,
                OfferPrice: body.OfferPrice,
                maxQty: body.maxQty === undefined || body.maxQty === '' ? null : body.maxQty,
                ExpiryDate: expiryDay(body.ExpiryDate),
                ShelfLife: shelfLifeValue(body.ShelfLife),
                Buy2Price: body.Buy2Price !== undefined && body.Buy2Price !== '' ? parseFloat(body.Buy2Price) : null
            };
    
            // SQL query to insert the new product variant
            let sql = "INSERT INTO ProductVariants SET ?";
    
            pool.query(sql, InsertVariants, (err, results) => {
                if (err) {
                    console.log("Error in adding Variant:", err);
                    return resp.json({ "Status": 0, "Message": "Error in adding Variant" });
                }
    
                // Check if the variant was successfully added
                if (results.affectedRows === 1) {
                    return resp.json({ 'Status': 1, "Message": "Product Variant Added Successfully" });
                } else {
                    console.log("Error in adding Variant:", results.affectedRows);
                    return resp.json({ "Status": 0, "Message": "Error in adding Variant" });
                }
            });
        } catch (err) {
            console.log("Exception in adding Product Variant:", err);
            return resp.status(500).json({ "Status": 0, "Message": "Error in adding Product Variant" });
        }
    },
    





    deletekit : async (req, resp, next) => {
        let Kitdelete; // per-request (were implicit globals)
        try {
            console.log('delete kit')
           

            Kitdelete=await deletekit(req.params.KitID)          
            if (Kitdelete==0){
                resp.json({ "Status": 0, "Message": "Error in deleting Kit" });}

            return resp.json({ "Status": 1, "Message": "Kit deleted successfully" });
        
        }
        catch (err) {
            console.log("exception in deleting Kit ", err);
            return resp.status(500).json({ "Status": 0, "Message": "Error in deleting Kit" });
        }
    },





    RecommendedProducts : async (req, resp, next) => {
        let query; // per-request (were implicit globals)
        try{
            query = "select Rp.*,P.ProductName,P.ImageUrl,P.ProductImages from RecommendedProducts Rp inner join Products P on P.ProductID=Rp.ProductID where Rp.Status!=0"
            let results = await CommonController.products(query);  
            console.log(results.length,'results')         
            return resp.json({"Status":1,"Products":results})
            
        }
        catch(e){
            
            
            console.log(e)
            return resp.json({"Status":0,"Message":'error'})
        }
    },
    

// Buy 1 / Buy 2 / Buy More product offers
buyMoreConfig: async (req, resp, next) => {
    try {
        const { ConfigID } = req.params;

        let query;

        if (ConfigID) {
            query = "SELECT * FROM buy_more_config WHERE ConfigID=" + ConfigID;
        } else {
            query = "SELECT * FROM buy_more_config ORDER BY CreatedAt DESC";
        }

        const results = await CommonController.commonget(query);

        return resp.json({
            Status: 1,
            BuyMoreConfig: results || []
        });

    } catch (err) {
        return resp.json({
            Status: 1,
            BuyMoreConfig: []
        });
    }
},

updateBuyMoreConfig: async (req, resp, next) => {
    try {
        const ConfigID = req.params.ConfigID;

        const {
            ProductID,
            OfferType,
            OfferQuantity,
            OfferPrice,
            IsActive
        } = req.body;

        // Check if config exists
        const checkQuery =
            "SELECT * FROM buy_more_config WHERE ConfigID=" + ConfigID;

        const existing =
            await CommonController.commonget(checkQuery);

        if (existing.length === 0) {

            // Create new config
            const insertQuery =
                "INSERT INTO buy_more_config " +
                "(ProductID, OfferType, OfferQuantity, OfferPrice, IsActive) " +
                "VALUES (" +
                ProductID +
                ", '" +
                OfferType +
                "', " +
                OfferQuantity +
                ", " +
                OfferPrice +
                ", " +
                IsActive +
                ")";

            await CommonController.commonget(insertQuery);

            return resp.json({
                Status: 1,
                Message: "Buy More config added successfully"
            });

        } else {

            // Update existing config
            const updateQuery =
                "UPDATE buy_more_config SET " +
                "OfferType='" +
                OfferType +
                "', OfferQuantity=" +
                OfferQuantity +
                ", OfferPrice=" +
                OfferPrice +
                ", IsActive=" +
                IsActive +
                " WHERE ConfigID=" +
                ConfigID;

            await CommonController.commonget(updateQuery);

            return resp.json({
                Status: 1,
                Message: "Buy More config updated successfully"
            });
        }

    } catch (err) {
        console.log(
            "exception in updating buy more config",
            err
        );

        return resp.status(500).json({
            Status: 0,
            Message: "Error in updating buy more config"
        });
    }
},

deleteBuyMoreConfig: async (req, resp, next) => {
    try {
        const ConfigID = req.params.ConfigID;

        const query =
            "UPDATE buy_more_config SET IsActive=0 WHERE ConfigID=" +
            ConfigID;

        await CommonController.commonget(query);

        return resp.json({
            Status: 1,
            Message: "Buy More config deactivated successfully"
        });

    } catch (err) {
        console.log(
            "exception in deleting buy more config",
            err
        );

        return resp.status(500).json({
            Status: 0,
            Message: "Error in deleting buy more config"
        });
    }
}

};

module.exports = adminproductcontroller;


function convertimage(ProductID,ImageUrl) {
    let image; // per-request (were implicit globals)
    try {
        return new Promise(function (resolve, reject) {
            
            
            

            let base64String = 'data:image/png;base64,' + ImageUrl; // Not a real image 
            let base64Image = base64String.split(';base64,').pop(); 
            var imagename = Date.now() + "_" +ProductID+ '.png'
            console.log(imagename,'imagename')
            image = "ImageUrl=" + pool.escape(imagename) + "";
            fs.writeFile("images/"+imagename, base64Image, { encoding: 'base64' }, function (err) {

                const fileContent = fs.readFileSync("images/"+imagename);
                const params = {
                    Bucket: process.env.bucketname,Key: 'Products/' + imagename, 
                    Body: fileContent,
                    ACL: 'public-read'
                };            
              console.log(params)
                s3.upload(params, function (err, data) {
                    if (err) {
                        console.log(err)
                        return resolve(-1)
                    }
                    console.log("UPDATE Products SET " + image + " WHERE ProductID=" +ProductID)
                    pool.query("UPDATE Products SET " + image + " WHERE ProductID=" + ProductID + ";", function (err, results, fields) { })

                    console.log(`File uploaded successfully. ${data.Location}`);  
                            
                    
                    
                });
            });

            return resolve(1)
        });
    }
    catch (err) {
        console.log(err)
        resolve(-1)
    }
}

function convertimagekit(KitID,ImageUrl) {
    let image; // per-request (were implicit globals)
    try {
        return new Promise(function (resolve, reject) {
            
            
            

            let base64String = 'data:image/png;base64,' + ImageUrl; // Not a real image 
            let base64Image = base64String.split(';base64,').pop(); 
            var imagename = Date.now() + "_" +KitID+ '.png'
            console.log(imagename,'imagename')
            image = "ImageUrl=" + pool.escape(imagename) + "";
            fs.writeFile("images/"+imagename, base64Image, { encoding: 'base64' }, function (err) {

                const fileContent = fs.readFileSync("images/"+imagename);
                const params = {
                    Bucket: process.env.bucketname,Key: 'Products/' + imagename, 
                    Body: fileContent,
                    ACL: 'public-read'
                };            
              console.log(params)
                s3.upload(params, function (err, data) {
                    if (err) {
                        console.log(err)
                        return resolve(-1)
                    }
                    console.log("UPDATE Kits SET " + image + " WHERE KitID=" +KitID)
                    pool.query("UPDATE Kits SET " + image + " WHERE KitID=" + KitID + ";", function (err, results, fields) { })

                    console.log(`File uploaded successfully. ${data.Location}`);  
                            
                    
                    
                });
            });

            return resolve(1)
        });
    }
    catch (err) {
        console.log(err)
        resolve(-1)
    }
}

function getcategoryid(CategoryID) {
    try {
        return new Promise(function (resolve, reject) {
            pool.query("select * from Categories where CategoryID=? and status=1", [CategoryID], async (err, results) => {
                
                if(err) {                    
                    return reject(-1);
                    } 
                    
                else{

                    console.log("retrived categories : ", results.length);
                    resolve(results)}
                
            });
        });
    }
    catch (err) {
        console.log("error in retrieving categories");
        return reject(-1);
    }
}

function getsubcategoryid(SubCategoryID) {
    try {
        return new Promise(function (resolve, reject) {
            pool.query("select * from SubCategories where SubCategoryID=? and status=1", [SubCategoryID], async (err, results) => {
                
                if(err) {                    
                    return reject(-1);
                    } 
                    
                else{

                    console.log("retrived categories : ", results.length);
                    resolve(results)}
                
            });
        });
    }
    catch (err) {
        console.log("error in retrieving categories");
        return reject(-1);
    }
}

function getvariant(VariantID) {
    try {
        return new Promise(function (resolve, reject) {
            pool.query("select * from ProductVariants where VariantID=?", [VariantID], async (err, results) => {
                
                if(err) {                    
                    return reject(-1);
                    } 
                    
                else{

                    console.log("retrived ProductVariants : ", results.length);
                    resolve(results)}
                
            });
        });
    }
    catch (err) {
        console.log("error in retrieving ProductVariants");
        return reject(-1);
    }
}

function variantby_variantid(VariantID) {
    try {
        return new Promise(function (resolve, reject) {
            pool.query("select * from ProductVariants where VariantID=?", [VariantID], async (err, results) => {
                
                if(err) {                    
                    return resolve(-1);} 

                console.log("retrived Products variants: ", results.length);
                if (results.length == 1) {                    
                        return resolve(results)}
                else {                    
                        return resolve(0);}
            });
        });
    }
    catch (err) {
        console.log("error in retrieving Products");
        return resolve(-1);
    }
}

function getkits() {
    try {
        return new Promise(function (resolve, reject) {
            console.log("select P.*,C.CategoryName,S.SubCategoryName from Products P inner join Categories C on \
            C.CategoryID=P.CategoryID inner join SubCategories S on P.SubCategoryID=S.SubCategoryID\
            where P.Status!=0 and P.Type=2 order by P.ProductName asc")
            
            pool.query("select P.*,C.CategoryName,S.SubCategoryName from Products P inner join Categories C on \
            C.CategoryID=P.CategoryID inner join SubCategories S on P.SubCategoryID=S.SubCategoryID\
            where P.Status!=0 and P.Type=2 order by P.ProductName asc", async (err, results) => {
                
                if(err) {
                    console.log("exception in retriving products",err)
                    return reject(-1);
                }                
                    console.log("retrived Products : ", results.length);
                    resolve(results)
               
            });
        });
    }
    catch (err) {
        console.log("error in retrieving Products",err);
        return reject(-1);
    }
}

// Other names a product is searched by ("neyyi, nei"), from text or a list: trimmed,
// without duplicates, at most 30. Stored comma-separated; null when empty.
function cleanKeywords(value) {
    const list = Array.isArray(value) ? value : String(value || '').split(',');
    const seen = new Set();
    const out = [];
    for (const k of list.map((x) => String(x).trim().replace(/\s+/g, ' ')).filter(Boolean)) {
        if (k.length > 40 || seen.has(k.toLowerCase())) continue;
        seen.add(k.toLowerCase());
        out.push(k);
    }
    return out.length ? out.slice(0, 30).join(', ') : null;
}

function createproduct(body) {
    let subcategorycheck; // per-request (were implicit globals)
    try {
        return new Promise(async function (resolve, reject) {
            if (body.Description == null || body.Description == undefined)
                                body.Description = 'NA'
            
            if (body.ProductImages == null || body.ProductImages == undefined){
                body.ProductImages = []}

            if (body.CategoryID == null || body.CategoryID == undefined)
                                body.CategoryID = 0
            
            if (body.SubCategoryID == null || body.SubCategoryID == undefined){
                                body.SubCategoryID = 0}
            else{
                subcategorycheck = await getsubcategoryid(body.SubCategoryID)
                if(subcategorycheck.length == 0){
                    return resolve(2)}
            }

            // Parameterised insert: values go in as they are (no manual quote escaping).
            let InsertProducts = {ProductImages:JSON.stringify(body.ProductImages),SubCategoryID:body.SubCategoryID,ProductName: String(body.ProductName).trim(), Description: body.Description,ImageUrl: "NA",status:1,CategoryID:body.CategoryID,Type:body.Type,SearchKeywords:cleanKeywords(body.SearchKeywords),IsChilled:Number(body.IsChilled) ? 1 : 0}
            let sql = "INSERT INTO Products set ?";
            pool.query(sql, InsertProducts, (err, results) => {
                    console.log('add product')
                    if(err){
                                console.log(err)
                                return reject(-1)}
                    if (results.affectedRows == 1) {
                                resolve({"status":1,"ID":results.insertId})}
                    else {
                                console.log("error in insert Product to table ", results.affectedRows);
                                reject(-1)}
            }) 
        });
    }
    catch (err) {
        reject(-1)
    }
}

// Inserts the packs sent with a new product, one after another, and resolves when all are saved.
async function addvariantsfromproducts(product, ProductVariants) {
    for (const v of ProductVariants) {
        const row = {
            ProductID: product['ID'],
            metrictype: v.metrictype,
            status: 1,
            metricvalue: v.metricvalue,
            Price: v.Price,
            OfferPrice: v.OfferPrice == null ? 0 : v.OfferPrice,
            AvailableQty: v.AvailableQty,
            ExpiryDate: expiryDay(v.ExpiryDate),
            ShelfLife: shelfLifeValue(v.ShelfLife),
        };
        await new Promise((resolve, reject) => pool.query('INSERT INTO ProductVariants SET ?', row, (err, results) => {
            if (err) { console.log('error in adding Variant', err); return reject(-1); }
            if (results.affectedRows !== 1) { console.log('error in adding Variant', results.affectedRows); return reject(-1); }
            return resolve();
        }));
    }
    return 1;
}

function deleteproduct(ProductID) {

    return new Promise(function (resolve, reject) {
        pool.query("delete from Products where ProductID=?",[ProductID], function (err, results, fields) {
            if (err) {               
                console.log("Error in checking ProductID from DB :" + err);
                reject(0);
            }
            else {
                
                console.log(results.affectedRows, 'affected rows')
                if (results.affectedRows > 0) {                    
                    resolve(1);
                }
                else {                    
                    console.log("error in product delete delete product");
                    resolve(0);
                }
            }
        });
    });
}

function deletekit(KitID) {

    return new Promise(function (resolve, reject) {
        pool.query("delete from Kits where KitID=?",[KitID], function (err, results, fields) {
            if (err) {               
                console.log("Error in checking KitID from DB :" + err);
                reject(0);
            }
            else {
                
                console.log(results.affectedRows, 'affected rows')
                if (results.affectedRows > 0) {                    
                    resolve(1);
                }
                else {                    
                    console.log("error in deleting kit");
                    resolve(0);
                }
            }
        });
    });
}

function deletevariants_variantid(VariantID) {

    return new Promise(function (resolve, reject) {
        pool.query("delete from ProductVariants where VariantID=?",[VariantID], function (err, results, fields) {
            if (err) {               
                console.log("Error in checking ProductVariants from DB :" + err);
                reject(0);
            }
            else {
                
                console.log(results.affectedRows, 'affected rows')
                if (results.affectedRows > 0) {                    
                    resolve(1);
                }
                else {                    
                    console.log("error in product delete cariant");
                    resolve(0);
                }
            }
        });
    });
}

function createkit(body) {
    try {
        return new Promise(function (resolve, reject) {
            let InsertKits = {KitName: body.KitName, Description: body.Description,ImageUrl: "NA",status:1,Price: body.Price,OfferPrice: body.OfferPrice}
            let sql = "INSERT INTO Kits set ?";
            pool.query(sql, InsertKits, (err, results) => {
                    console.log('add Kits')
                    if(err){
                                console.log(err)
                                return reject(-1)}
                    if (results.affectedRows == 1) {
                                resolve({"status":1,"ID":results.insertId})}
                    else {
                                console.log("error in insert Kits to table ", results.affectedRows);
                                reject(-1)}
            }) 
        });
    }
    catch (err) {
        reject(-1)
    }
}

function createRecommendedProduct(body) {
    try {
        return new Promise(function (resolve, reject) {
            let InsertRecommendedProducts = {ProductID: body.ProductID,status:1}
            let sql = "INSERT INTO RecommendedProducts set ?";
            pool.query(sql, InsertRecommendedProducts, (err, results) => {
                    console.log('add RecommendedProducts')
                    if(err){
                                console.log(err)
                                return reject(-1)}
                    if (results.affectedRows == 1) {
                                resolve({"status":1,"ID":results.insertId})}
                    else {
                                console.log("error in insert RecommendedProducts to table ", results.affectedRows);
                                reject(-1)}
            }) 
        });
    }
    catch (err) {
        reject(-1)
    }
}

function deleteRecommendedProducts(RecProductID) {

    return new Promise(function (resolve, reject) {
        console.log(RecProductID)
        pool.query("update RecommendedProducts set Status=0 where RecProductID=?",[RecProductID], function (err, results, fields) {
            if (err) {               
                console.log("Error in checking RecProductID from DB :" + err);
                reject(0);
            }
            else {
                
                console.log(results.affectedRows, 'affected rows')
                if (results.affectedRows > 0) {                    
                    resolve(1);
                }
                else {                    
                    console.log("error in deleting kit");
                    resolve(0);
                }
            }
        });
    });
}
;

