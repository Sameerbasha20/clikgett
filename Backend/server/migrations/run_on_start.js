// Runs before the server on every container start (Dockerfile CMD), so each deploy
// brings the database up to date. If a migration fails the server does not start and
// Render keeps the previous deploy live.
//
// Only add migrations that are safe to run again and again (CREATE TABLE IF NOT EXISTS,
// "insert if missing"). One-off data changes (e.g. timestamps_utc_migration.js) must
// stay manual.
const MIGRATIONS = [
    require('./print_store_migration'),
    require('./product_unlock_limits_migration'),
    require('./enquiry_attachments_migration'),
    require('./notification_preferences_migration'),
    require('./cashback_mode_migration'),
    require('./unlock_deals_threshold_migration'),
    require('./order_settings_migration'),
    require('./auth_refresh_tokens_migration'),
    require('./doorstep_upi_migration'),
    require('./customer_rewards_migration'),
    require('./clikgett_cash_wording_migration'),
    require('./sale_limits_migration'),
    require('./receiver_details_migration'),
    require('./product_chilled_migration'),
    require('./promotions_migration'),
    require('./password_hash_upgrade_migration'),
    require('./db_hardening_migration'),
    require('./admin_roles_migration'),
    require('./home_snacks_third_migration'),
    require('./rider_applications_migration'),
    require('./delivery_saved_migration'),
    require('./store_notice_and_slots_migration'),
    require('./membership_v2_migration'),
    require('./notification_images_and_milestones_migration'),
    require('./product_shelf_life_migration'),
    require('./deals_milestones_closures_migration'),
    require('./audience_targeting_migration'),
    require('./push_token_dedupe_migration'),
    require('./scheduled_notifications_migration'),
    require('./app_texts_migration'),
    require('./birthday_prompt_migration'),
];

// Tables only docker/mysql/init.sql creates (MySQL runs it once, on an empty database). If one is
// missing, the database was made by an older version of the code; the migrations cannot fix that.
const BASE_TABLES = ['product_unlocks', 'Rewards', 'AdminShopToggleSettings', 'OrderStatusTimeline'];

async function checkBaseTables() {
    const pool = require('../utils/db');
    const rows = await new Promise((resolve, reject) => pool.query(
        'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)',
        [BASE_TABLES], (e, r) => (e ? reject(e) : resolve(r))));
    const have = new Set(rows.map((r) => r.TABLE_NAME));
    const missing = BASE_TABLES.filter((t) => !have.has(t));
    if (missing.length) {
        console.error(`[migrations] This database is missing tables (${missing.join(', ')}): it was created by an older version of the code.`);
        console.error('[migrations] Local Docker: reset the local database with  docker compose down -v  then  docker compose up -d --build');
        console.error('[migrations] (this deletes only the local Docker database; never do it on the live server).');
        process.exit(1);
    }
}

// Waits for the database (up to 2 minutes): right after a fresh start MySQL may still be getting ready.
async function waitForDatabase() {
    const pool = require('../utils/db');
    const ping = () => new Promise((resolve, reject) => pool.query('SELECT 1', (e) => (e ? reject(e) : resolve())));
    const deadline = Date.now() + 120000;
    for (let attempt = 1; ; attempt++) {
        try { await ping(); return; } catch (err) {
            const notReady = ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR'].includes(err.code);
            if (!notReady || Date.now() > deadline) throw err;
            if (attempt === 1 || attempt % 5 === 0) console.log(`[migrations] waiting for the database (${err.code})...`);
            await new Promise((r) => setTimeout(r, 3000));
        }
    }
}

(async () => {
    await waitForDatabase();
    await checkBaseTables();
    for (const migration of MIGRATIONS) {
        await migration.run();
    }
    console.log(`[migrations] ${MIGRATIONS.length} up to date`);
    process.exit(0);
})().catch((err) => {
    console.error(`[migrations] failed, not starting the server: ${err.code || ''} ${err.message}`);
    process.exit(1);
});
