let CommonController = function () { };
const mysql = require('mysql');
const axios = require('axios')
const fs = require('fs')
const path = require("path")
require('dotenv').config()
require('dotenv').config()
const createCsvWriter = require("csv-writer")
var moment = require('moment');

const pool = require('../utils/db');

const { initializeApp, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const { resume } = require('pdfkit');

// Firebase service account for customer push notifications: the git-ignored file
// utils/clikgett.json locally, or FIREBASE_SERVICE_ACCOUNT_JSON (the file's contents)
// on hosts like Render. Without either the backend still runs; pushes are skipped.
const loadServiceAccount = () => {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    try {
        return require('../utils/clikgett.json');
    } catch (e) {
        return null;
    }
};
const serviceAccount = loadServiceAccount();
if (serviceAccount) {
    initializeApp({ credential: cert(serviceAccount) });
} else {
    console.warn('[Firebase] No service account configured; push notifications are disabled.');
}

const s3 = require('../utils/s3');
const media = require('../utils/media');
const { packText } = require('../utils/packText');
const category_s3 = "http://clikgett-media.local/Categories/"
const Products_s3 = "http://clikgett-media.local/Products/"

CommonController.settings = () => {
    try {

        return new Promise(function (resolve, reject) {

            var query = "select \
            (select SettingValue from Settings  where SettingKey='MinOrderValue') as MinOrderValue,\
            (select SettingValue from Settings  where SettingKey='warehouselong') as Longitude,\
            (select SettingValue from Settings  where SettingKey='deliveryCoverageKm') as Radius"
            // console.log(query)
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {
                    resolve(results)
                }
            });
        });
    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

CommonController.currentdate = () => {
    let CreatedAt, createdAt, issuedate; // per-request (were implicit globals)
    try {

        return new Promise(function (resolve, reject) {

            createdAt = new Date()
            createdAt.setHours(createdAt.getHours() + 5)
            createdAt.setMinutes(createdAt.getMinutes() + 30)
            createdAt = new Date(createdAt);
            CreatedAt = moment(createdAt, 'yyyy-MM-dd’T’HH:mm:ss.SSSZ').format('YYYY-MM-DD HH:mm:ss');
            issuedate = moment(createdAt, 'yyyy-MM-dd’T’HH:mm:ss.SSSZ').format('YYYY-MM-DD');
            resolve(issuedate)
        });
    }
    catch (err) {
        console.log("exception in checking warehouses", err);
        reject(-1);
    }
}

// The order a notification is about: Body.OrderID, or "Order #1249" / "#1249" in the text.
CommonController.orderIdFromNotification = (Body) => {
    const explicit = parseInt(Body && Body.OrderID, 10);
    if (explicit > 0) return explicit;
    const text = `${(Body && Body.Title) || ''} ${(Body && Body.Message) || ''}`;
    const m = text.match(/order\s*(?:id)?\s*[:#]?\s*#?\s*(\d{3,})/i) || text.match(/#(\d{3,})\b/);
    return m ? parseInt(m[1], 10) : null;
};

CommonController.Send_Notification = (Body, UserID, Type) => {
    return new Promise(async (resolve, reject) => {
        try {
            // Admin broadcasts are promotional; everything else is about the customer's orders.
            await CommonController.send_push_notifications(Body, UserID, Type === 'admin' ? 'offers' : 'orders')


            let Insert_Notifications = {
                Title: Body.Title,
                Message: Body.Message,
                UserID: UserID,
                Type: 1,
                // Lets the app open the order when the notification is tapped.
                OrderID: CommonController.orderIdFromNotification(Body),
            }
            // Optional picture (admin notifications), stored in its portable media form.
            if (Body.ImageUrl) Insert_Notifications.ImageUrl = String(Body.ImageUrl).slice(0, 500);

            console.log('Insert_Notifications', Insert_Notifications)
            let sql = "INSERT INTO UserNotifications  set ?";

            pool.query(sql, Insert_Notifications, (err, results) => {
                if (err) {
                    console.log('Error adding UserNotifications:', err.sqlMessage || err);
                    return resolve(-1);
                }
                if (results && results.affectedRows === 1) {
                    return resolve(results.insertId);
                } else {
                    return resolve(-1);
                }
            });

        }
        catch (err) {
            console.log("exception in marking student Attendance", err);
            reject({ "Status": 0, "Message": "Something went wrong" })
        }
    });
}

// category: 'orders' (order/wallet/referral updates) or 'offers' (promotions, cart reminders).
// The customer can switch either off in the app; the in-app notification list still gets the message.
CommonController.send_push_notifications = (Body, UserID, category = 'orders') => {
    return new Promise(async function (resolve, reject) {
        try {
            let Get_Fcm = "Select FCMToken, NotifyOrderUpdates, NotifyOffers from Users where UserID=" + pool.escape(UserID);
            let ResultFcm = await CommonController.commonget(Get_Fcm);
            if (!ResultFcm || ResultFcm.length === 0 || !ResultFcm[0]['FCMToken']) {
                console.log('No user or FCM token found for UserID:', UserID);
                return resolve(0);
            }
            const wanted = category === 'offers' ? ResultFcm[0]['NotifyOffers'] : ResultFcm[0]['NotifyOrderUpdates'];
            if (wanted === 0) {
                return resolve(0);
            }

            // A broadcast with a picture goes as a standard notification so Android itself shows the
            // big picture (the app's own notification builder only shows text). No data block: the
            // app would otherwise show a second, text-only copy. iPhone shows it via fcmOptions.
            const withPicture = category === 'offers' && Body.PushImageUrl;
            const message = withPicture ? {
                notification: {
                    title: String(Body.Title || 'ClikGett'),
                    body: String(Body.Message || ''),
                    imageUrl: String(Body.PushImageUrl),
                },
                android: {
                    priority: 'high',
                    notification: { imageUrl: String(Body.PushImageUrl), sound: 'default' },
                },
                apns: {
                    payload: { aps: { 'mutable-content': 1, sound: 'default' } },
                    fcmOptions: { imageUrl: String(Body.PushImageUrl) },
                },
                token: ResultFcm[0]['FCMToken'],
            } : {
                data: {
                    title: String(Body.Title || 'ClikGett Notification'),
                    body: String(Body.Message || ''),
                    // Full public picture address; the app downloads it and shows it in the notification.
                    ...(Body.PushImageUrl ? { image: String(Body.PushImageUrl) } : {}),
                },
                apns: {
                    payload: {
                        aps: {
                            contentAvailable: true,
                        },
                    },
                    headers: {
                        "apns-push-type": "background",
                        "apns-priority": "5",
                        "apns-topic": "io.flutter.plugins.firebase.messaging",
                    },
                },
                token: ResultFcm[0]['FCMToken'],
            };
            console.log(message, 'notification_message body');

            {
                getMessaging().send(message)
                    .then((response) => {
                        console.log('Successfully sent message:❤️❤️❤️', response);
                        resolve(1);
                    })
                    .catch((error) => {
                        console.error('Error sending notificationmessage:❤️❤️❤️', error);
                        // Clean up dead/unregistered FCM token from database
                        if (error && (error.code === 'messaging/registration-token-not-registered' || error.errorInfo?.code === 'messaging/registration-token-not-registered' || (error.message && error.message.includes('NotRegistered')))) {
                            console.log(`[FCM] Token for UserID ${UserID} is expired/unregistered. Clearing invalid FCMToken.`);
                            pool.query("UPDATE Users SET FCMToken = NULL WHERE UserID = ?", [UserID], (dbErr) => {
                                if (dbErr) console.error("Error clearing stale FCM token:", dbErr);
                            });
                        }
                        resolve(0);
                    });
            }
        } catch (err) {
            console.log("exception in getting FCMToken", err);
            resolve(0);
        }
    });
}


CommonController.getproducts = (query, params) => {
    let variants; // per-request (were implicit globals)
    try {
        // console.log(query,'***************************************************************************')
        return new Promise(function (resolve, reject) {
            const queryCallback = async (err, results) => {
                if (err) {
                    console.log("exception in retrieving Products", err);
                    return reject(-1);
                }
                else {
                    console.log("retrieved Products : ", results.length);
                    if (results.length > 0) {
                        // All variants in one query (one query per product took seconds on a remote DB).
                        let variantsByProduct = new Map();
                        try {
                            variantsByProduct = await CommonController.getvariantsForProducts(results.map((r) => r.ProductID));
                        } catch (e) {
                            console.error('loading product variants failed', e.message);
                        }
                        for (var j = 0; j < results.length; j++) {
                            variants = variantsByProduct.get(results[j].ProductID) || [];
                            results[j].ProductVariants = variants;

                            if (results[j].ImageUrl && results[j].ImageUrl !== "NA" && !results[j].ImageUrl.startsWith("http")) {
                                results[j].ImageUrl = Products_s3 + results[j].ImageUrl;
                            }

                            // Ensure ProductImages is parsed as an array
                            try {
                                results[j].ProductImages = typeof results[j].ProductImages === 'string'
                                    ? JSON.parse(results[j].ProductImages)
                                    : (results[j].ProductImages || []);
                            } catch (e) {
                                results[j].ProductImages = []; // Fallback in case JSON parsing fails
                            }

                            // Update each ProductImage URL with the S3 prefix
                            for (var i = 0; i < results[j].ProductImages.length; i++) {
                                if (results[j].ProductImages[i] && !results[j].ProductImages[i].startsWith("http")) {
                                    results[j].ProductImages[i] = Products_s3 + results[j].ProductImages[i];
                                }
                            }
                        }
                        // Category / subcategory names (the app tags cold drinks "Chilled" from them).
                        try {
                            const catIds = [...new Set(results.map((r) => r.CategoryID).filter(Boolean))];
                            const subIds = [...new Set(results.map((r) => r.SubCategoryID).filter(Boolean))];
                            const [cats, subs] = await Promise.all([
                                catIds.length ? CommonController.commonget('SELECT CategoryID, CategoryName FROM Categories WHERE CategoryID IN (?)', [catIds]) : [],
                                subIds.length ? CommonController.commonget('SELECT SubCategoryID, SubCategoryName FROM SubCategories WHERE SubCategoryID IN (?)', [subIds]) : [],
                            ]);
                            const catName = new Map(cats.map((c) => [c.CategoryID, c.CategoryName]));
                            const subName = new Map(subs.map((s) => [s.SubCategoryID, s.SubCategoryName]));
                            results.forEach((r) => {
                                r.CategoryName = catName.get(r.CategoryID) || r.CategoryName || null;
                                r.SubCategoryName = subName.get(r.SubCategoryID) || r.SubCategoryName || null;
                            });
                        } catch (e) {
                            console.log('attaching category names failed', e.message);
                        }
                        // Flash-sale prices and bulk tiers, so cards match the cart.
                        try {
                            await require('../services/ProductDeals').attachDeals(results);
                        } catch (e) {
                            console.log('attaching deals failed', e.message);
                        }
                        resolve(results);
                    }
                    else {
                        resolve(results);
                    }
                }
            };

            if (params !== undefined) {
                pool.query(query, params, queryCallback);
            } else {
                pool.query(query, queryCallback);
            }
        });
    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

CommonController.Get_Order_Complete_Detail = (query) => {
    try {
        return new Promise(async function (resolve, reject) {
            let OrderResults = await CommonController.commonget(query)

            for (var j = 0; j < OrderResults.length; j++) {

                OrderResults[j].DeliveryInstructions = JSON.parse(OrderResults[j].DeliveryInstructions)
                let cartitems = await getorderitems(OrderResults[j].OrderID)
                OrderResults[j].orderitems = cartitems

                let GetUserDetails = "select FirstName from Users where UserID=" + OrderResults[j]['UserID']
                let UserResults = await CommonController.commonget(GetUserDetails)
                if (UserResults.length > 0) {
                    OrderResults[j].UserName = UserResults[0]['FirstName']
                }
                else {
                    OrderResults[j].UserName = "NA"
                }
                console.log(OrderResults[j].deliveredDateTime, 'deliveredDateTime')
                OrderResults[j].InvoiceFile = media.urlFor("orderinvoice/" + OrderResults[j].InvoiceFile)

                // Created_At=new Date(OrderResults[j].deliveredDateTime)                    
                // Created_At.setHours( Created_At.getHours() + 5 )
                // Created_At.setMinutes(Created_At.getMinutes() + 30)
                // Created_At=new Date(Created_At);                        
                // OrderResults[j].deliveredDateTime = moment(Created_At, 'yyyy-MM-dd’T’HH:mm:ss.SSSZ').format('YYYY-MM-DD HH:mm:ss');

                if (OrderResults[j].EstimateDateTime && OrderResults[j].EstimateDateTime !== 0 && OrderResults[j].EstimateDateTime !== '0') {
                    OrderResults[j].EstimateDateTime = moment(OrderResults[j].EstimateDateTime).format('YYYY-MM-DD HH:mm:ss');
                } else {
                    OrderResults[j].EstimateDateTime = null;
                }

                // Attach latest driver delay details if reported
                try {
                    let delayQuery = "SELECT Reason, RequestedMinutes, ApprovedMinutes, Remarks, CreatedAt FROM OrderDelays WHERE OrderID = " + OrderResults[j].OrderID + " ORDER BY DelayID DESC LIMIT 1";
                    let delayRows = await CommonController.commonget(delayQuery);
                    if (delayRows && delayRows.length > 0) {
                        const d = delayRows[0];
                        OrderResults[j].LatestDelayReason = d.Reason;
                        OrderResults[j].LatestDelayRemarks = d.Remarks || '';
                        OrderResults[j].LatestDelayMinutes = d.ApprovedMinutes || d.RequestedMinutes || 0;
                        OrderResults[j].DelayUpdatedAt = moment(d.CreatedAt).format('YYYY-MM-DD HH:mm:ss');

                        const friendlyReasons = {
                            'HEAVY_TRAFFIC': 'heavy traffic',
                            'WEATHER_CONDITIONS': 'weather conditions',
                            'HEAVY_RAIN': 'weather conditions',
                            'STORE_PREPARATION_DELAY': 'store preparation delay',
                            'RESTAURANT_DELAY': 'store preparation delay',
                            'ORDER_NOT_READY': 'order not ready for pickup',
                            'ORDER_ISSUE': 'order not ready for pickup',
                            'DIFFICULTY_LOCATING_CUSTOMER': 'difficulty locating your address',
                            'CUSTOMER_LOCATION_ISSUE': 'difficulty locating your address',
                            'VEHICLE_ISSUE': 'delivery vehicle issue',
                            'ROAD_BLOCK': 'road block / diversion',
                            'APP_NETWORK_ISSUE': 'network connectivity issue',
                            'OTHER': (d.Remarks && d.Remarks.trim().length > 0) ? d.Remarks.trim() : 'operational delay'
                        };
                        OrderResults[j].LatestDelayReasonText = friendlyReasons[d.Reason] || d.Reason.replace(/_/g, ' ').toLowerCase();
                    }
                } catch (delErr) {
                    console.error("Error fetching latest delay details for order:", delErr);
                }

            }
            resolve(OrderResults)

        });

    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

CommonController.products = (query) => {
    try {
        console.log(query)
        return new Promise(function (resolve, reject) {
            pool.query(query, async (err, results) => {
                if (err) {
                    console.log("exception in retrieving Products", err);
                    return reject(-1);
                }
                else {
                    console.log("retrived Products : ", results.length);
                    if (results.length > 0) {
                        for (var j = 0; j < results.length; j++) {
                            if (results[j].ImageUrl !== "NA") {
                                results[j].ImageUrl = Products_s3 + results[j].ImageUrl;
                            }

                            // Ensure ProductImages is parsed as an array
                            try {
                                results[j].ProductImages = JSON.parse(results[j].ProductImages) || [];
                            } catch (e) {
                                results[j].ProductImages = []; // Fallback in case JSON parsing fails
                            }

                            // Update each ProductImage URL with the S3 prefix
                            for (var i = 0; i < results[j].ProductImages.length; i++) {
                                results[j].ProductImages[i] = Products_s3 + results[j].ProductImages[i];
                            }
                        }
                        resolve(results)
                    }
                    else {
                        resolve(results)
                    }

                }


            });
        });

    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

CommonController.GetReferredDetails = (UserID, OrderID) => {
    let RefferedUserID; // per-request (were implicit globals)
    try {
        return new Promise(async function (resolve, reject) {
            let GetUsers = `select * from Users where UserID=?`
            console.log(GetUsers)
            let UserResults = await CommonController.commonget(GetUsers, [UserID])
            console.log(UserResults)
            if (UserResults.length > 0) {
                if (UserResults[0]['ReferredBy'] != null && UserResults[0]['ReferredBy'] != "NA") {

                    let GetReferral = `select * from Users where MyReferralCode=${pool.escape(UserResults[0]['ReferredBy'].toUpperCase())}`;
                    console.log(GetReferral, 'GetReferral')
                    let ResultReferral = await CommonController.commonget(GetReferral)
                    if (ResultReferral.length > 0) {
                        RefferedUserID = ResultReferral[0]['UserID']
                        // RefferedUserID = UserResults[0]['ReferredBy']

                        // Earlier delivered orders only: this order is already marked delivered.
                        let GetOrders = `select OrderID from Orders where UserID = ? and OrderStatus in (1) and OrderID <> ?`;
                        let ResultOrders = await CommonController.commonget(GetOrders, [UserID, OrderID]);
                        console.log('referral amount resultorder', ResultOrders);
                        if (ResultOrders.length == 0) {
                            let referralRewardCredited = false;
                            try {
                                const ReferralRewards = require('./ReferralRewards');
                                const outcome = await ReferralRewards.processReward({
                                    referredUserId: UserID,
                                    triggerEvent: 'first_order',
                                    orderId: OrderID
                                });
                                if (outcome && outcome.success) {
                                    referralRewardCredited = true;
                                }
                            } catch (refErr) {
                                console.error("Error in ReferralRewards.processReward:", refErr);
                            }
                            if (!referralRewardCredited) {
                                await CommonController.Referred_Amount_Details(RefferedUserID, UserID, OrderID, "Order");
                            }
                            let referredUserNotification = {
                                Title: `ClikGett - Referral Amount Added`,
                                Message: "You've Received a Referral Bonus!"
                            };
                            await CommonController.send_push_notifications(referredUserNotification, RefferedUserID);
                            await CommonController.Send_Notification(referredUserNotification, RefferedUserID);
                            referredUserNotification = {
                                Title: `ClikGett - Cashback Earned on Your First Order`,
                                Message: "You've earned cashback for completing your first order delivery!"
                            };
                            await CommonController.send_push_notifications(referredUserNotification, UserID);
                            await CommonController.Send_Notification(referredUserNotification, UserID);
                            resolve(1);
                        } else {
                            console.log("not a first order");
                            resolve(1);
                        }
                    } else {
                        console.log("refreed user not exists");
                        resolve(1);
                    }
                } else {
                    console.log("no one reffered");
                    resolve(1);
                }
            } else {
                console.log("No one reffered this user");
                resolve(1);
            }
        });

    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

CommonController.Referred_Amount_Details = (RefferedUserID, UserID, OrderID, Type) => {
    let Amount, ContentID, ContentType; // per-request (were implicit globals)
    try {
        return new Promise(async function (resolve, reject) {
            let newUser_viaReferralCode_bonus_amount = 0;
            if (Type == "Order") {
                ContentType = 2
                ContentID = OrderID;
                let GetConfig = await CommonController.Get_Configuration()
                var newArray = GetConfig.filter(function (el) {
                    if (el.SettingKey == 'Referral_firstorderBonus') {
                        Amount = el.SettingValue
                    }
                    if (el.SettingKey == 'ReferAmount') {
                        newUser_viaReferralCode_bonus_amount = el.SettingValue;
                    }
                });
            }
            else {
                ContentType = 1
                ContentID = UserID
                let GetConfig = await CommonController.Get_Configuration()
                var newArray = GetConfig.filter(function (el) {
                    if (el.SettingKey == 'Refferal_SignupBonus') {
                        Amount = el.SettingValue
                    }
                });
            }
            if (Type == 'Order'){
              await CommonController.Add_To_Wallet(RefferedUserID, ContentType, ContentID, Amount)
              await CommonController.Add_To_Wallet(UserID, 1, ContentID, newUser_viaReferralCode_bonus_amount);
              await CommonController.save_to_users_wallets(RefferedUserID, Amount);
              await CommonController.save_to_users_wallets(UserID, newUser_viaReferralCode_bonus_amount);
            }
            else
              await CommonController.save_to_users_wallets(RefferedUserID, Amount);
            resolve(1);
        })
    }
    catch (err) {
        console.log("exception in checking Wallets", err);
        reject(-1);
    }
}


CommonController.Add_To_Wallet = (RefferedUserID, ContentType, ContentID, Amount,Description) => {
    try {
        return new Promise(async function (resolve, reject) {

            let Insert_Notifications = {
                UserID: RefferedUserID,
                Amount: Amount,
                Credited_Debited: 1,
                ContentType: ContentType,
                ContentID: ContentID,
                Description: Description || 'NA'
            }

            console.log('Insert_Notifications', Insert_Notifications)
            let sql = "INSERT INTO Wallets  set ?";

            pool.query(sql, Insert_Notifications, (err, results) => {
                if (!err && results && results.affectedRows === 1) {
                    return resolve(results.insertId)
                }
                else {
                    console.log("error in adding Walletss", err);
                    return reject(-1)
                }
            })
        })
    }
    catch (err) {
        console.log("exception in checking Wallets", err);
        reject(-1);
    }
}


CommonController.Add_To_Wallet_Debit = (RefferedUserID, ContentType, ContentID, Amount,Description) => {
    try {
        return new Promise(async function (resolve, reject) {
	    if (ContentType == 3)
                Description = "Amount debited for Order ID: " + ContentID || ''
            let Insert_Notifications = {
                UserID: RefferedUserID,
                Amount: Amount,
                Credited_Debited: 2,
                ContentType: ContentType,
                ContentID: ContentID,
                Description: Description || 'NA'
            }

            console.log('Insert_Notifications', Insert_Notifications)
            let sql = "INSERT INTO Wallets  set ?";

            pool.query(sql, Insert_Notifications, (err, results) => {
                if (!err && results && results.affectedRows === 1) {
                    return resolve(results.insertId)
                }
                else {
                    console.log("error in adding Walletss", err);
                    return reject(-1)
                }
            })
        })
    }
    catch (err) {
        console.log("exception in checking Wallets", err);
        reject(-1);
    }
}

CommonController.save_to_users_wallets = (RefferedUserID, Amount) => {
    try {
        return new Promise(async function (resolve, reject) {

            let UpdateUsers = `update Users set WalletAmount = WalletAmount+${parseFloat(Amount)} where UserID=${RefferedUserID}`
            console.log(UpdateUsers, 'update user wallet')
            await CommonController.commonget(UpdateUsers)
            resolve(1)

        })
    }
    catch (err) {
        console.log("exception in checking Wallets", err);
        reject(-1);
    }
}


CommonController.Get_Configuration = () => {
    return new Promise(async function (resolve, reject) {
        let GetSettings = "select * from Settings"
        let ResultSettings = await CommonController.commonget(GetSettings)
        resolve(ResultSettings)
    })
}



/** Active variants for many products at once: Map(ProductID -> variants[]). */
CommonController.getvariantsForProducts = async (productIds) => {
    const ids = [...new Set(productIds.filter(Boolean))];
    const map = new Map();
    if (!ids.length) return map;
    const rows = await new Promise((resolve, reject) => pool.query(
        "select * from ProductVariants where ProductID in (?) and status=1 order by ProductID, VariantID", [ids],
        (err, results) => (err ? reject(err) : resolve(results || []))));
    for (const row of rows) {
        if (!map.has(row.ProductID)) map.set(row.ProductID, []);
        map.get(row.ProductID).push(row);
    }
    return map;
};

CommonController.getproductvariants = (ProductID) => {
    return new Promise(function (resolve, reject) {
        pool.query("select * from ProductVariants where ProductID=? and status=1", [ProductID], (err, results) => {
            if (err) {
                console.error("Database error retrieving product variants for ProductID:", ProductID, err);
                return reject(err);
            }
            resolve(results || []);
        });
    });
};

CommonController.kitsanditems = (query, key) => {
    let items; // per-request (were implicit globals)
    try {
        console.log(query, '***************************************************************************')
        return new Promise(function (resolve, reject) {
            pool.query(query, async (err, results) => {
                if (err) {
                    console.log("exception in retrieving kits", err);
                    return reject(-1);
                }
                else {
                    console.log("retrived kits : ", results.length);
                    if (results.length > 0) {
                        for (var j = 0; j < results.length; j++) {

                            items = await CommonController.getkititems(results[j]['KitID'], key)
                            results[j].KitItems = items
                            console.log(results[j].ImageUrl)
                            if (results[j].ImageUrl != "NA" && results[j].ImageUrl != "")
                                results[j].ImageUrl = Products_s3 + results[j].ImageUrl


                        }

                    }
                    resolve(results)

                }


            });
        });

    }
    catch (err) {
        console.log("exception in checking kits", err);
        reject(-1);
    }
}

CommonController.getkititems = (KitID, key) => {
    let query; // per-request (were implicit globals)
    // Plain products carry KitID 0 and have no kit items; skip the query.
    if (!KitID || Number(KitID) === 0) return Promise.resolve([]);
    try {
        return new Promise(function (resolve, reject) {
            if (key == 'user')
                query = "select KI.*,P.ProductName,V.metrictype,V.metricvalue,P.ImageUrl,V.Price,V.OfferPrice,V.AvailableQty from KitItems KI inner join Products P on \
                    P.ProductID=KI.ProductID inner join ProductVariants V on V.VariantID=KI.VariantID \
                    where KI.KitID="+ KitID
            else
                query = "select KI.*,P.ProductName,V.metrictype,V.metricvalue,P.ImageUrl,V.Price,V.OfferPrice,V.AvailableQty from KitItems KI inner join Products P on \
                    P.ProductID=KI.ProductID inner join ProductVariants V on V.VariantID=KI.VariantID \
                    where KI.KitID="+ KitID
            console.log(query, 'getkititems')
            pool.query(query, async (err, results) => {

                if (err) {
                    console.log("exception in retrieving KitItems", err);
                    return reject(-1)
                }

                else {
                    for (var j = 0; j < results.length; j++) {
                        if (results[j].ImageUrl != "NA" && results[j].ImageUrl != "")
                            results[j].ImageUrl = Products_s3 + results[j].ImageUrl
                    }
                    resolve(results)
                }

            });
        });

    }
    catch (err) {
        console.log("exception in checking KitItems", err);
        reject(-1);
    }
}

CommonController.getuserdetail = (UserID) => {
    try {

        return new Promise(function (resolve, reject) {

            var query = "select *,FirstName as UserName from Users where UserID=" + UserID
            console.log(query)
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {
                    if (results.length == 0) {
                        results.push({ "EmailID": "NA", "MobileNumber": "NA" })
                    }
                    //console.log(results)
                    resolve(results)
                }
            });
        });
    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

// Runs a query. Pass request-derived values as `inputs` (an array, one entry per ?)
// instead of interpolating them into the SQL string.
CommonController.commonget = (query, inputs) => {
    try {

        return new Promise(function (resolve, reject) {
            const params = inputs === undefined ? [] : (Array.isArray(inputs) ? inputs : [inputs]);
            pool.query(query, params, function (err, results, fields) {
                if (err) {
                    console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {
                    resolve(results)
                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

CommonController.Update_NotificationLastSeen = (Query) => {
    return new Promise(async (resolve, reject) => {
        try {
            let CurrentTime = await CommonController.CurrentUTC_DateTime()
            pool.query(Query, [CurrentTime], function (err, result, fields) {
                if (err) {
                    console.log("Error in updating the AdminUser:" + err);
                    reject({ "Status": 0, "Message": "Error in updating AdminUser" })
                }
                else {
                    console.log("update affectedRows:" + result.affectedRows);
                    resolve(result.affectedRows > 0 ? 1 : 2);

                }
            })

        }
        catch (err) {
            console.log("exception in adding Documents", err);
            reject({ "Status": 0, "Message": "Something went wrong" })
        }
    });
}

CommonController.CurrentUTC_DateTime = () => {
    let currentdatetime; // per-request (were implicit globals)
    return new Promise(async (resolve, reject) => {
        try {
            var datetimenow = new Date(Date.now());
            currentdatetime = moment(datetimenow).format('yyyy-MM-DD HH:mm:ss');
            resolve(currentdatetime)


        } catch (error) {
            reject({ "Status": 0, "Message": "Something went wrong" })
        }
    });
}

CommonController.convertdate = (CreatedAtDate) => {
    let Created_At, converteddate; // per-request (were implicit globals)
    try {

        return new Promise(function (resolve, reject) {
            // console.log(CreatedAtDate,'date conversion common controller')
            Created_At = new Date(CreatedAtDate)
            Created_At.setHours(Created_At.getHours() + 5)
            Created_At.setMinutes(Created_At.getMinutes() + 30)
            Created_At = new Date(Created_At);
            converteddate = moment(Created_At).add(5, "hours").add(30, "minutes").format('YYYY-MM-DD HH:mm:ss');

            resolve(converteddate)
        });
    }
    catch (err) {
        console.log("exception in checking warehouses", err);
        reject(-1);
    }
}

CommonController.getcategories = (query) => {
    try {
        console.log(query, 'common category controller')
        return new Promise(function (resolve, reject) {
            pool.query(query, async (err, results) => {
                if (err) {
                    console.log("exception in retrieving categories", err);
                    return reject(-1);
                }
                else {
                    console.log("retrived categories : ", results.length);
                    if (results.length > 0) {
                        for (var j = 0; j < results.length; j++) {

                            if (results[j].ImageUrl && results[j].ImageUrl != "NA") {
                                if (!results[j].ImageUrl.startsWith("http://") && !results[j].ImageUrl.startsWith("https://")) {
                                    results[j].ImageUrl = category_s3 + results[j].ImageUrl;
                                }
                            }


                        }
                        resolve(results)
                    }
                    else {
                        resolve(results)
                    }

                }


            });
        });

    }
    catch (err) {
        console.log("exception in checking settingslist", err);
        reject(-1);
    }
}

CommonController.commondelete = (query) => {
    try {

        return new Promise(function (resolve, reject) {

            console.log(query, 'common controller')
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {

                    resolve(results)

                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

CommonController.CommonUpdate_Function = (queryString, params = []) => {
    try {
        return new Promise(function (resolve, reject) {
            pool.query(queryString, params, function (err, result, fields) {
                if (err) {
                    console.log("Error in updating the DB:" + err);
                    reject(-1)
                }
                else {
                    if (result.affectedRows > 0) {
                        resolve(1)
                    }
                    else {
                        resolve(2)
                    }
                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

function getorderitems(OrderID) {
    var queryString = "";

    queryString = "select oi.*,p.ProductImages  from OrderItems oi inner join Products p on p.ProductID=oi.ProductID\
     where oi.OrderID=?";

    return new Promise(function (resolve, reject) {
        pool.query(queryString, [OrderID], function (err, results, fields) {
            if (err) {
                console.log("Error in checking OrderID from DB :" + err);
                reject(0);
            }
            else {
                if (results.length > 0) {
                    for (var j = 0; j < results.length; j++) {


                        // Ensure ProductImages is parsed as an array
                        try {
                            results[j].ProductImages = JSON.parse(results[j].ProductImages) || [];
                        } catch (e) {
                            results[j].ProductImages = []; // Fallback in case JSON parsing fails
                        }
                        // Update each ProductImage URL with the S3 prefix
                        for (var i = 0; i < results[j].ProductImages.length; i++) {
                            results[j].ProductImages[i] = Products_s3 + results[j].ProductImages[i];
                        }
                        console.log(results[j].ProductImages)
                    }
                    for (let iterator of results) {
                        iterator['KitItems'] = JSON.parse(iterator['KitItems'])
                    }
                    resolve(results);
                }
                else {
                    resolve([]);
                }
            }
        });
    });
}

CommonController.generateCsv = async (results) => {

    if (results.length == 0) return
    const headers = Object.keys(results[0]).map(key => ({
        id: key,
        title: key.charAt(0).toUpperCase() + key.slice(1)
    }));


    const fileName = `${new Date().getTime()}`

    //const filePath = path.join(__dirname, fileName);
    const filePath = path.join(fileName)

    // Create CSV writer
    const csvWriter = createCsvWriter.createObjectCsvWriter({
        path: filePath,
        header: headers
    });


    // Write CSV to file
    await csvWriter.writeRecords(results);
    console.log('CSV file generated successfully');

    // Read the generated CSV file
    const fileContent = fs.readFileSync(filePath);


    const params = {
        Bucket: process.env.bucketname,
        Key: "csv/" + fileName, // File name you want to save as in S3
        Body: fileContent,
        ContentType: "text/csv",
        ACL: "public-read",
    };
    // Uploading files to the bucket

    let fileUrl = media.urlFor("csv/" + fileName);
    try {
        const uploadpdf = await s3.upload(params).promise();
        fileUrl = uploadpdf.Location || fileUrl;
    } catch (s3Err) {
        console.warn('S3 upload warning (using fallback URL):', s3Err.message);
    }
    try { fs.unlinkSync(filePath); } catch (e) { console.warn('Temp CSV unlink deferred:', e.message); }
    console.log('Local CSV file deleted');
    return fileUrl;

}

CommonController.getCategoryPriority = (query) => {
    try {

        return new Promise(function (resolve, reject) {

            console.log(query, 'common controller')
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {

                    resolve(results)

                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

CommonController.updateCategoryPriority = (query) => {
    try {

        return new Promise(function (resolve, reject) {

            console.log(query, 'common controller')
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {

                    resolve(1)

                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

CommonController.getWalletTransactions = (query) => {
    try {

        return new Promise(function (resolve, reject) {

            console.log(query, 'common controller')
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {

                    resolve(results)

                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

CommonController.updateWalletAmount = (query) => {
    try {

        return new Promise(function (resolve, reject) {

            console.log(query, 'common controller')
            pool.query(query, function (err, results, fields) {
                if (err) {
                    // console.log("Error in checking ID from DB :" + err);
                    reject(-1);
                }
                else {

                    resolve(1)

                }
            });
        });
    }
    catch (err) {
        console.log("exception in getting results", err);
        reject(-1);
    }
}

// DLT template "Otp msg" in TextSpeed. The text must match the registered template exactly.
const OTP_TEMPLATE_ID = '1777178973707336049';
const otpTemplateText = (num) =>
    `welcome to Clikgett .Your Clikgett OTP to create your account is ${num}. It is valid for 10 minutes. Never share this OTP with anyone.https://apps.apple.com/in/app/clikgett/id6746932740`;

CommonController.sendSms = async (number, otp) => {
    const message = encodeURIComponent(otpTemplateText(otp));

    const url1 = `https://sms.textspeed.in/vb/apikey.php?apikey=${process.env.TEXTSPEED_APIKEY}&senderid=CLKGET&templateid=${OTP_TEMPLATE_ID}&number=${number}&message=${message}`

    let response;
    try {
        response = await axios.post(url1, null, { timeout: 10000 });
    } catch (e) {
        console.warn(`[otp-sms] ****${String(number).slice(-4)}: request failed: ${e.message}`);
        throw e;
    }
    const sent = response.data?.status == "Success";
    // console.warn stays on in production; logs the provider's answer, never the code.
    console.warn(`[otp-sms] ****${String(number).slice(-4)}: status=${response.data?.status} reply=${JSON.stringify(response.data).slice(0, 300)}`);
    // A failed counter update must not turn a delivered OTP into an error for the customer.
    if (sent)
       await updateOTPs_sent().catch(() => console.warn('[otp-sms] OTP counter update failed'))
    return sent;
};

// Store owner's new-order SMS (TextSpeed, DLT templates).
//
// Default: the "Your order means a lot to us" template (fixed text, no variables), sent exactly as
// registered. A different template is switched on from the server's .env, no code change:
//   ORDER_SMS_TEMPLATE_ID  19-digit DLT template id
//   ORDER_SMS_SENDER       its registered sender (e.g. BSNKRM)
//   ORDER_SMS_TEXT         the text exactly as registered on DLT, with these in place of {#var#}:
//                          {order} order number, {customer} customer name, {mobile} customer mobile,
//                          {amount} order amount (e.g. "New Order Alert! A new order #{order} has been
//                          placed on ClikGett. Customer: {customer}, Mobile: {mobile}, Order Amount:
//                          Rs.{amount}. Please check the Admin Dashboard.")
// The text must match the DLT-registered text word for word, or operators drop the SMS even though
// TextSpeed answers "Success".
const ORDER_ALERT_TEMPLATE_ID = '1777178711494080521';
const ORDER_ALERT_SENDER = 'BSNKRM'; // this template is registered under sender BSNKRM, not CLKGET
const ORDER_ALERT_TEXT = 'BSN KIRANAM: Your order means a lot to us. Thanks for shopping with us, and we look forward to serving you again.';

// A DLT variable ({#var#}) can hold at most 30 characters.
const smsVar = (v, fallback = '-') => {
    const t = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    return (t && t.toUpperCase() !== 'NA' ? t : fallback).slice(0, 30);
};

/** Order number, customer name, mobile and amount for the alert. ref: an OrderID or "photo <code>". */
CommonController.orderAlertDetails = async (ref) => {
    const out = { order: String(ref), customer: '-', mobile: '-', amount: '-' };
    try {
        const photo = String(ref).match(/^photo (.+)$/);
        if (photo) {
            const [r] = await CommonController.commonget(
                `SELECT r.RequestCode, u.FirstName, u.LastName, u.MobileNumber FROM PhotoOrderRequests r
                   LEFT JOIN Users u ON u.UserID = r.UserID WHERE r.RequestCode = ? LIMIT 1`, [photo[1]]);
            out.order = photo[1];
            if (r) { out.customer = [r.FirstName, r.LastName].filter((x) => x && x !== 'NA').join(' '); out.mobile = r.MobileNumber; }
            out.amount = 'to be priced';
        } else {
            const [r] = await CommonController.commonget(
                `SELECT o.OrderID, o.GrandTotal, o.ReceiverName, o.ReceiverMobile, u.FirstName, u.LastName, u.MobileNumber
                   FROM Orders o LEFT JOIN Users u ON u.UserID = o.UserID WHERE o.OrderID = ? LIMIT 1`, [ref]);
            if (r) {
                out.customer = [r.FirstName, r.LastName].filter((x) => x && x !== 'NA').join(' ') || r.ReceiverName;
                out.mobile = r.MobileNumber || r.ReceiverMobile;
                const amt = Number(r.GrandTotal);
                out.amount = Number.isFinite(amt) ? (amt % 1 ? amt.toFixed(2) : String(amt)) : '-';
            }
        }
    } catch (e) {
        console.warn(`[order-sms] ${ref}: could not read the order details: ${e.message}`);
    }
    return { order: smsVar(out.order), customer: smsVar(out.customer), mobile: smsVar(out.mobile), amount: smsVar(out.amount) };
};

/** The template, sender and text to send for this order (no network call). */
CommonController.orderAlertMessage = async (ref, env = process.env) => {
    const customId = (env.ORDER_SMS_TEMPLATE_ID || '').trim();
    const customText = (env.ORDER_SMS_TEXT || '').trim();
    const useCustom = /^[0-9]{19}$/.test(customId) && customText.length > 0;
    if (!useCustom) return { templateId: ORDER_ALERT_TEMPLATE_ID, sender: ORDER_ALERT_SENDER, text: ORDER_ALERT_TEXT };
    const customSender = (env.ORDER_SMS_SENDER || '').trim();
    const d = /\{(customer|mobile|amount)\}/.test(customText)
        ? await CommonController.orderAlertDetails(ref)
        : { order: smsVar(ref) };
    const text = customText.replace(/\{(order|customer|mobile|amount)\}/g, (m, k) => (d[k] != null ? d[k] : '-'));
    return { templateId: customId, sender: /^[A-Z]{6}$/.test(customSender) ? customSender : 'CLKGET', text };
};

// Telegram alert for new orders (a temporary second channel while the DLT SMS template is sorted out).
// Free text, so no DLT approval. Off unless both are set in the server's .env:
//   TELEGRAM_BOT_TOKEN   the bot's token from @BotFather
//   TELEGRAM_CHAT_IDS    chat id(s) to alert, comma separated (a person or a group)
const inr = (v) => { const n = Number(v); return Number.isFinite(n) ? (n % 1 ? n.toFixed(2) : String(n)) : '-'; };
const istTime = (v) => {
    if (!v) return '';
    const d = v instanceof Date ? v : new Date(String(v).includes('T') || /Z$/.test(String(v)) ? v : String(v).replace(' ', 'T') + 'Z');
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
};
const nameOf = (r) => [r.FirstName, r.LastName].filter((x) => x && x !== 'NA').join(' ');

/** The Telegram text for an order. ref: an OrderID or "photo <code>". */
CommonController.orderTelegramText = async (ref) => {
    const photo = String(ref).match(/^photo (.+)$/);
    if (photo) {
        const [r] = await CommonController.commonget(
            `SELECT r.RequestCode, u.FirstName, u.LastName, u.MobileNumber FROM PhotoOrderRequests r
               LEFT JOIN Users u ON u.UserID = r.UserID WHERE r.RequestCode = ? LIMIT 1`, [photo[1]]);
        return [
            `📷 New photo order ${photo[1]}`,
            `Customer: ${(r && nameOf(r)) || '-'}`,
            `Mobile: ${(r && r.MobileNumber) || '-'}`,
            'Amount: to be priced',
            '',
            'Open the Admin Dashboard → Photo Orders.',
        ].join('\n');
    }
    const [o] = await CommonController.commonget(
        `SELECT o.OrderID, o.GrandTotal, o.PaymentMethod, o.Address, o.FlatNo, o.LandMark, o.ScheduleStatus, o.ScheduledDateTime,
                o.ReceiverName, o.ReceiverMobile, u.FirstName, u.LastName, u.MobileNumber
           FROM Orders o LEFT JOIN Users u ON u.UserID = o.UserID WHERE o.OrderID = ? LIMIT 1`, [ref]);
    if (!o) return `🛒 New order #${ref}\nOpen the Admin Dashboard for the details.`;
    const items = await CommonController.commonget(
        'SELECT ProductName, Quantity, metricvalue, metrictype FROM OrderItems WHERE OrderID = ? ORDER BY OrderItemID', [ref]).catch(() => []);
    const lines = [
        `🛒 New order #${o.OrderID}`,
        `Customer: ${nameOf(o) || o.ReceiverName || '-'}`,
        `Mobile: ${o.MobileNumber || o.ReceiverMobile || '-'}`,
    ];
    if (o.ReceiverName && o.ReceiverName !== nameOf(o)) lines.push(`Receiver: ${o.ReceiverName}${o.ReceiverMobile ? ', ' + o.ReceiverMobile : ''}`);
    lines.push(`Amount: Rs.${inr(o.GrandTotal)}${o.PaymentMethod ? ' (' + o.PaymentMethod + ')' : ''}`);
    if (o.ScheduleStatus === 'Scheduled' && o.ScheduledDateTime) lines.push(`Scheduled for: ${istTime(o.ScheduledDateTime)}`);
    const address = [o.FlatNo, o.Address, o.LandMark && o.LandMark !== 'NA' ? 'near ' + o.LandMark : ''].filter((x) => x && String(x).trim()).join(', ');
    if (address) lines.push(`Address: ${address}`);
    if (items && items.length) {
        lines.push('', `Items (${items.length}):`);
        items.slice(0, 25).forEach((i) => {
            const pack = i.metricvalue && i.metrictype ? ` (${packText(i.metricvalue, i.metrictype)})` : '';
            lines.push(`• ${i.ProductName}${pack} ×${i.Quantity}`);
        });
        if (items.length > 25) lines.push(`… and ${items.length - 25} more`);
    }
    lines.push('', 'Open the Admin Dashboard to accept it.');
    return lines.join('\n');
};

CommonController.sendTelegramForNewOrder = async (ref, env = process.env) => {
    const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
    const chats = (env.TELEGRAM_CHAT_IDS || '').split(',').map((c) => c.trim()).filter((c) => /^-?[0-9]{3,20}$/.test(c));
    if (!token || !chats.length) return;
    // The order's items are saved just after the order row; give them a moment.
    await new Promise((r) => setTimeout(r, 2000));
    const text = await CommonController.orderTelegramText(ref);
    for (const chat of chats) {
        try {
            const r = await axios.post(`https://api.telegram.org/bot${token}/sendMessage`,
                { chat_id: chat, text, disable_web_page_preview: true }, { timeout: 10000 });
            console.warn(`[order-telegram] ${ref}: chat ${chat} ok=${r.data && r.data.ok}`);
        } catch (e) {
            const why = (e.response && e.response.data && e.response.data.description) || e.message;
            console.warn(`[order-telegram] ${ref}: chat ${chat} failed: ${why}`);
        }
    }
};

CommonController.sendSmsForNewOrder = async (orderId) => {
    // Telegram runs on its own: an SMS problem (or no SMS number) never stops it.
    CommonController.sendTelegramForNewOrder(orderId).catch((e) => console.warn(`[order-telegram] ${orderId}: ${e.message}`));
    // Store owner's number for new-order alerts. Local development sends none unless configured.
    const alertNumber = process.env.ADMIN_ALERT_MOBILE || (process.env.NODE_ENV === 'production' ? '9133446636' : '');
    if (!/^[6-9][0-9]{9}$/.test(alertNumber)) {
        if (process.env.NODE_ENV === 'production') console.warn(`[order-sms] order ${orderId}: skipped, ADMIN_ALERT_MOBILE is not a mobile number`);
        return;
    }
    const { templateId, sender, text } = await CommonController.orderAlertMessage(orderId);
    const message = encodeURIComponent(text);

    const url1 = `https://sms.textspeed.in/vb/apikey.php?apikey=${process.env.TEXTSPEED_APIKEY}&senderid=${sender}&templateid=${templateId}&number=${alertNumber}&message=${message}`

    const response = await axios.post(url1, null, { timeout: 10000 });
    // console.warn stays on in production (console.log is muted there), so the provider's answer is always in the log.
    console.warn(`[order-sms] order ${orderId}: template=${templateId} sender=${sender} status=${response.data?.status} reply=${JSON.stringify(response.data).slice(0, 300)}`);
    if(response.data?.status=="Success")
       await updateOTPs_sent()

};

CommonController.notificationMessages = async (status, id) => {

    const orderStatusMessages = [
        //{
        //    status: 1,
        //    Title: `Order Delivered #${id}`,
        //    Message: "Your order has been successfully delivered. Thank you for shopping with us!"
        //},
        //{
        //    status: 2,
        //    Title: `Order is Being Packed #${id}`,
        //    Message: "We're currently packing your order to ensure everything arrives safely and promptly."
        //},
        //{
        //    status: 3,
        //    Title: `Shipment Order Created #${id}`,
        //    Message: "We've created your shipment order. We'll keep you updated on the next steps!"
        //},
        //{
        //    status: 4,
        //    Title: `Order Cancelled #${id}`,
        //    Message: "Your order has been cancelled as per your request. Please let us know if you need help."
        //},
        {
            status: 5,
            Title: `🛵 Order Picked Up`,
            Message: "Your order is on the way and will reach you shortly."
        },
        //{
        //    status: 6,
        //    Title: `Order Returned #${id}`,
        //    Message: "We've received your returned order. Let us know if you'd like to reorder or need assistance."
        //},

        {
            status: 8,
            Title: `✅ Order Received`,
            Message: "We’re getting ready to pack your items."
        },

        {
            status: 7,
            Title: `📍 Arrived at Location`,
            Message: "Your order has reached your location and will be handed over to you soon."
        }
    ];


    return orderStatusMessages.find(item => item.status === status);
}

function updateOTPs_sent() {
    return new Promise((resolve, reject) => {
        let updateOTPcount = `update AdminUsers set OTPSent=OTPSent + 1 where AdminID=1;`;
        pool.query(updateOTPcount, async function (err, results) {
            if (err) {
                console.log("Error in updating OTPsCount: ", err);
                reject(0);
            }
            else {
                console.log("OTPsCount updated:", results.affectedRows);
                resolve(1);
            }
        });

    })
}
module.exports = CommonController;





CommonController.ProcessOrderCashback = async (OrderID, UserID) => {
    try {
        if (!OrderID || !UserID) return 0;
        const PricingEngine = require('../services/PricingEngine');

        // Check if cashback was already credited for this order. Feedback rewards share
        // ContentType 4, so match on the cashback description or they would block it.
        const existingTx = await new Promise(r => pool.query(
            "SELECT 1 FROM Wallets WHERE ContentID = ? AND UserID = ? AND ContentType = 4 AND Description LIKE 'Cashback earned%' LIMIT 1",
            [OrderID, UserID], 
            (e, rows) => r(rows || [])
        ));
        if (existingTx.length > 0) {
            console.log(`Cashback already processed for Order #${OrderID}`);
            return 0;
        }

        // Fetch OrderItems
        const orderItems = await new Promise(r => pool.query(
            "SELECT OI.ProductID, OI.VariantID, OI.Quantity, OI.Price, OI.OfferPrice, PV.Buy2Price FROM OrderItems OI LEFT JOIN ProductVariants PV ON OI.VariantID = PV.VariantID WHERE OI.OrderID = ?",
            [OrderID],
            (e, rows) => r(rows || [])
        ));

        if (!orderItems.length) return 0;

        const calculation = await PricingEngine.calculateCart(orderItems, null, UserID);
        const earnedCashback = calculation.CashbackEarned;

        if (earnedCashback > 0) {
            // Check CashbackMode setting
            let cashbackMode = 'automatic';
            try {
                const settingRows = await new Promise(r => pool.query("SELECT CashbackMode FROM AdminShopToggleSettings LIMIT 1", (e, rows) => r(rows || [])));
                if (settingRows && settingRows.length > 0 && settingRows[0].CashbackMode) {
                    cashbackMode = settingRows[0].CashbackMode.toLowerCase();
                }
            } catch (err) {
                console.error("Error reading CashbackMode:", err);
            }

            if (cashbackMode === 'disabled') {
                console.log(`Cashback processing disabled by AdminShopToggleSettings for Order #${OrderID}`);
                return 0;
            }

            if (cashbackMode === 'manual') {
                // Route to CashbackPending table for manual admin review (once per order)
                const queued = await new Promise(r => pool.query(
                    "SELECT 1 FROM CashbackPending WHERE OrderID = ? LIMIT 1", [OrderID], (e, rows) => r(rows || [])
                ));
                if (queued.length) {
                    console.log(`Cashback for Order #${OrderID} is already in the review queue`);
                    return 0;
                }
                await new Promise(r => pool.query(
                    "INSERT INTO CashbackPending (OrderID, UserID, CashbackAmount, Status, CreatedAt) VALUES (?, ?, ?, 'pending', NOW())",
                    [OrderID, UserID, earnedCashback],
                    (e, res) => r(res)
                ));
                console.log(`Cashback ₹${earnedCashback} queued for manual admin approval for Order #${OrderID}`);
                return earnedCashback;
            }

            const expiryDays = calculation.CashbackExpiryDays || 30;
            const insertWalletSql = `
                INSERT INTO Wallets (UserID, Amount, Credited_Debited, ContentType, ContentID, Description, ExpiryDate, IsExpired, CreatedAt)
                VALUES (?, ?, 1, 4, ?, ?, DATE_ADD(NOW(), INTERVAL ? DAY), 0, NOW())
            `;
            await new Promise(r => pool.query(
                insertWalletSql, 
                [UserID, earnedCashback, OrderID, `Cashback earned on Order #${OrderID}`, expiryDays],
                (e, res) => r(res)
            ));

            // Update user's wallet balance
            await new Promise(r => pool.query(
                "UPDATE Users SET WalletAmount = WalletAmount + ? WHERE UserID = ?",
                [earnedCashback, UserID],
                (e, res) => r(res)
            ));

            // Notify user
            const note = {
                Title: "Cashback Credited!",
                Message: `Congratulations! ₹${earnedCashback.toFixed(2)} cashback has been credited to your ClikGett Cash for Order #${OrderID}.`
            };
            await CommonController.Send_Notification(note, UserID);
            console.log(`Successfully credited ₹${earnedCashback} cashback for Order #${OrderID}`);
            return earnedCashback;
        }
        return 0;
    } catch (e) {
        console.error("Error in ProcessOrderCashback:", e);
        return 0;
    }
};
