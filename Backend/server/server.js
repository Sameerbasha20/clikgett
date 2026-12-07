'use strict';

// Hosting dashboards (e.g. Render's "Add from .env") can keep quotes around values;
// strip one matching pair so TRUST_PROXY='1', DB_SSL="true" etc. mean what they say.
for (const [key, value] of Object.entries(process.env)) {
    const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
    if (quoted) process.env[key] = quoted[2];
}

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const parser = require('body-parser');
const app = express();
require('dotenv').config();

if (process.env.NODE_ENV === 'production' && process.env.VERBOSE_LOGS !== 'true') {
    console.log = () => {};
    console.info = () => {};
}

process.on('unhandledRejection', (reason, promise) => {
    console.error('[FATAL] Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
    console.error('[FATAL] Uncaught Exception thrown:', err);
    // Controlled graceful termination to prevent corrupted server state
    setTimeout(() => {
        process.exit(1);
    }, 1000);
});

const userRouter = require('./routes/Users');
const authRouter = require('./routes/Auth');
const customerAccountRouter = require('./routes/CustomerAccount');
const categoryRouter = require('./routes/Categories');
const productRouter = require('./routes/Products');
const cartRouter = require('./routes/Carts');
const adminRouter = require('./routes/AdminUsers');
const bannerRouter = require('./routes/Banners');
const subcategoryRouter = require('./routes/SubCategories');
const adminproductRouter = require('./routes/AdminProducts');
const Promocoderouter = require('./routes/PromoCodes');
const Addressrouter = require('./routes/Address');
const Ordersrouter = require('./routes/Orders');
const AdminOrdersrouter = require('./routes/AdminOrders');
const deliveryboyrouter = require('./routes/DeliveryBoy');
const Productcsvrouter = require('./routes/Productcsv');
const AdminTimingRouter = require('./routes/AdminTiming');
const salesRouter = require('./routes/Sales');
const promotionsRouter = require('./routes/Promotions');
const scheduledNotificationsRouter = require('./routes/ScheduledNotifications');
const appTextsRouter = require('./routes/AppTexts');
const rewardsRouter = require('./routes/Rewards');
const buyMoreRouter = require('./routes/BuyMore');
const restrictionsRouter = require('./routes/ProductRestrictions');
const cartOffersRouter = require('./routes/CartOffers');
const membershipRouter = require('./routes/Membership');
const productUnlocksRouter = require('./routes/ProductUnlocks');
const homeSectionsRouter = require('./routes/AdminHomeSections');
const searchAnalyticsRouter = require('./routes/SearchAnalytics');
const cashbackAdminRouter = require('./routes/CashbackAdmin');
const healthRouter = require('./routes/Health');
const photoOrdersRouter = require('./routes/PhotoOrders');
const adminPhotoOrdersRouter = require('./routes/AdminPhotoOrders');
const riderApplications = require('./routes/RiderApplications');
const customerRequestsRouter = require('./routes/CustomerRequests');
const adminCustomerRequestsRouter = require('./routes/AdminCustomerRequests');
const printStoreRouter = require('./routes/PrintStore');
const stockLevelsRouter = require('./routes/StockLevels');

// Behind nginx / a load balancer set TRUST_PROXY=1 so rate limits see each client's
// own IP instead of the proxy's.
if (process.env.TRUST_PROXY) {
    app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
}

// The apps send no Origin header and the admin is served from the same origin, so in
// production only origins listed in CORS_ORIGINS (comma-separated) may call the API
// from a browser. Development allows any origin.
const corsOrigins = String(process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({
    origin: (origin, callback) => callback(null,
        !origin || process.env.NODE_ENV !== 'production' || corsOrigins.includes(origin))
}));

app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
});
app.disable('x-powered-by');

app.use(require('./utils/requestContext').middleware);

// Files from the MinIO bucket, served at /media; JSON responses carry this server's own
// /media address (utils/media.js).
const media = require('./utils/media');
const storage = require('./utils/s3');
app.use(media.rewriteResponses);
app.get('/media/*', media.serve(storage));
app.put('/media/*', media.receive(storage));

// Login and code endpoints get tight per-IP limits on top of the per-number limits in
// services/LoginOtp.js; everything else a generous one. Phones on one Wi-Fi share an IP.
const rateLimit = require('express-rate-limit');
const limiter = (windowMinutes, max, message) => rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { Status: 0, status: 0, Message: message }
});
const adminPrefixes = ['/api/adminuser', '/api/adminusers', '/api/admin'];
app.use([
    '/api/users/login/sendotp', '/api/users/signup/sendotp', '/api/deliveryboy/sendotp',
    ...adminPrefixes.flatMap((p) => [`${p}/send-2fa-sms`, `${p}/login-otp/send`])
], limiter(10, 20, 'Too many code requests from this network. Please try again in a few minutes.'));
app.use([
    '/api/users/login/verifyotp', '/api/deliveryboy/login',
    ...adminPrefixes.flatMap((p) => [`${p}/login`, `${p}/verify-2fa`, `${p}/login-otp/verify`])
], limiter(10, 40, 'Too many login attempts from this network. Please try again in a few minutes.'));
app.use('/api', limiter(1, parseInt(process.env.API_RATE_LIMIT_PER_MINUTE, 10) || 600,
    'Too many requests. Please slow down.'));

// Razorpay signs the exact raw body, so this route must come before the JSON parsers.
const PaymentRecovery = require('./services/PaymentRecovery');
app.post('/api/payments/razorpay-webhook', express.raw({ type: 'application/json', limit: '1mb' }), PaymentRecovery.webhook);

// Request log: hide anything secret-looking in query strings (invoice keys, any
// token an old app version still puts in a URL).
morgan.token('url', (req) => String(req.originalUrl || req.url || '')
    .replace(/([?&](?:token|key|access_token|otp|password)=)[^&#]*/gi, '$1[hidden]'));
app.use(morgan('dev'));

const PORT = process.env.PORT || '5000';

try {
    app.use(parser.urlencoded({ extended: true }));
    // Photo orders and product requests send one base64 image (a phone photo) in JSON.
    app.use(parser.json({ limit: "15mb" }));
    
    app.use('/api/users', userRouter);
    app.use('/api/auth', authRouter);
    app.use('/api/account', customerAccountRouter);
    app.use('/api/categories', categoryRouter);
    app.use('/api/products', productRouter);
    app.use('/api/carts', cartRouter);
    app.use('/api/adminuser', adminRouter);
    app.use('/api/adminusers', adminRouter);
    app.use('/api/banners', bannerRouter);
    app.use('/api/subcategories', subcategoryRouter);
    app.use('/api/adminproducts', adminproductRouter);
    app.use('/api/promocodes', Promocoderouter);    
    app.use('/api/address', Addressrouter);
    app.use('/api/orders', Ordersrouter);
    app.use('/api/adminorders', AdminOrdersrouter);
    app.use('/api/deliveryboy', deliveryboyrouter);
    app.use('/api/productcsv', Productcsvrouter);
    app.use('/api/csv', Productcsvrouter);
    app.use('/api/admintiming', AdminTimingRouter);
    app.use('/api/sales', salesRouter);
    app.use('/api/promotions', promotionsRouter);
    app.use('/api/scheduled-notifications', scheduledNotificationsRouter);
    app.use('/api/app-texts', appTextsRouter);
    app.use('/api/rewards', rewardsRouter);
    app.use('/api/milestones', rewardsRouter);
    app.use('/api/buymore', buyMoreRouter);
    app.use('/api/restrictions', restrictionsRouter);
    app.use('/api/cartoffers', cartOffersRouter);
    app.use('/api/membership', membershipRouter);
    app.use('/api/product-unlocks', productUnlocksRouter);
    app.use('/api/admin-home-sections', homeSectionsRouter);
    app.use('/api/search-analytics', searchAnalyticsRouter);
    app.use('/api/cashback', cashbackAdminRouter);
    app.use('/api/photo-orders', photoOrdersRouter);
    app.use('/api/admin/photo-orders', adminPhotoOrdersRouter);
    app.use('/api/rider-signup', riderApplications.signup);
    app.use('/api/admin/rider-applications', riderApplications.admin);
    app.use('/api/print', printStoreRouter);
    app.use('/api/admin-stock', stockLevelsRouter);
    app.use('/api/admin-wallet-check', require('./routes/WalletCheck'));
    app.use('/api/customer', customerRequestsRouter);
    app.use('/api/admin', adminCustomerRequestsRouter);

    // ── Health check endpoints (no auth required) ──────────────────────────
    // Mounted at both /health and /api/health so both paths work.
    app.use('/health', healthRouter);
    app.use('/api/health', healthRouter);

    // Unknown API paths answer JSON (not Express's HTML page).
    app.use('/api', (req, res) => res.status(404).json({ Status: 0, Message: 'Not found' }));
    // Last stop for errors: JSON for the apps, details only in the server log.
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        if (err && err.type === 'entity.too.large') return res.status(413).json({ Status: 0, Message: 'The upload is too large' });
        if (err && err.type === 'entity.parse.failed') return res.status(400).json({ Status: 0, Message: 'The request is not valid JSON' });
        console.error(`[error] ${req.method} ${req.originalUrl}:`, err && (err.stack || err.message || err));
        if (res.headersSent) return undefined;
        return res.status(500).json({ Status: 0, Message: 'Something went wrong. Please try again.' });
    });

    const httpServer = app.listen(PORT, () => {
        console.log('==================================================');
        console.log('ClikGett Backend Started');
        console.log(`Port:       ${PORT}`);
        console.log(`Health:     http://localhost:${PORT}/health`);
        console.log(`API Health: http://localhost:${PORT}/api/health`);
        console.log(`DB Health:  http://localhost:${PORT}/api/health/db`);
        console.log('==================================================');
        // BACKGROUND_JOBS=off for a copy that must not act on its own (a rehearsal on
        // restored data, or a second instance during a switch-over): the sweep refunds
        // real Razorpay payments.
        if (process.env.BACKGROUND_JOBS === 'off') {
            console.log('[Jobs] Background jobs are off (BACKGROUND_JOBS=off)');
        } else {
            PaymentRecovery.start();
            require('./services/CustomerRewards').start();
            require('./services/Housekeeping').start();
            require('./services/ScheduledPushes').start();
            // Abandoned-cart detection and reminders (active 0-4h, grace 4-6h, abandoned 6h+).
            require('./services/RetentionEngine').startAbandonedCartRunner();
        }
        // Say in the logs why the database is unreachable (hosts hide /health until it passes).
        require('./utils/db').query('SELECT 1', (err) => {
            if (err) {
                console.error(`[DB] Cannot connect to ${process.env.DB_HOST || process.env.HOST}:${process.env.DB_PORT || 3306} ` +
                    `as ${process.env.DB_USER} (database ${process.env.DB_NAME || process.env.db}, SSL ${process.env.DB_SSL === 'true' ? 'on' : 'off'}, ` +
                    `CA ${process.env.DB_SSL_CA_PEM ? 'from DB_SSL_CA_PEM' : 'none'}): ${err.code || ''} ${err.message}`);
            } else {
                console.log('[DB] Connected');
            }
        });
    });
    // Phones reuse idle connections; Node's default 5 s idle timeout closes them
    // just as the app sends the next request ("Connection closed before full header").
    httpServer.keepAliveTimeout = 65000;
    httpServer.headersTimeout = 66000;

    // Deploys and restarts send SIGTERM: finish requests in flight, then close the database.
    let stopping = false;
    const shutdown = (signal) => {
        if (stopping) return;
        stopping = true;
        console.log(`[shutdown] ${signal}: finishing open requests`);
        httpServer.close(() => {
            require('./utils/db').end(() => process.exit(0));
        });
        setTimeout(() => process.exit(0), 15000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}
catch (e) {
    console.log(e, 'error');
}
