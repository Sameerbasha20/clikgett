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
];

(async () => {
    for (const migration of MIGRATIONS) {
        await migration.run();
    }
    console.log(`[migrations] ${MIGRATIONS.length} up to date`);
    process.exit(0);
})().catch((err) => {
    console.error(`[migrations] failed, not starting the server: ${err.code || ''} ${err.message}`);
    process.exit(1);
});
