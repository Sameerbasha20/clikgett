// Version 2 store settings on AdminShopToggleSettings (Settings > Operational in admin):
//   - customer notice for high demand / heavy rain etc. with optional extra delivery minutes
//   - scheduled-delivery slots (defaults = the slots the 1.2.5 app has built in)
// Safe to re-run (runs on every deploy via run_on_start.js).
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const hasColumn = async (table, column) => {
    const [row] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return row.n > 0;
};

const COLUMNS = [
    ['StoreNoticeEnabled', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ['StoreNoticeType', "VARCHAR(20) NOT NULL DEFAULT 'info'"],
    ['StoreNoticeText', 'VARCHAR(300) NULL'],
    ['StoreNoticeUntil', 'DATETIME NULL'],
    ['NoticeExtraETAMinutes', 'INT NOT NULL DEFAULT 0'],
    ['SlotsEnabled', 'TINYINT(1) NOT NULL DEFAULT 1'],
    ['SlotStartHour', 'INT NOT NULL DEFAULT 8'],
    ['SlotEndHour', 'INT NOT NULL DEFAULT 22'],
    ['SlotIntervalMinutes', 'INT NOT NULL DEFAULT 120'],
    ['SlotLeadMinutes', 'INT NOT NULL DEFAULT 60'],
    ['SlotMaxDays', 'INT NOT NULL DEFAULT 30'],
    ['SlotMaxOrders', 'INT NULL'],
];

async function run() {
    for (const [name, type] of COLUMNS) {
        if (!(await hasColumn('AdminShopToggleSettings', name))) {
            await query(`ALTER TABLE AdminShopToggleSettings ADD COLUMN ${name} ${type}`);
            console.log(`Store notice/slots: added ${name}`);
        }
    }
    console.log('Store notice and slots migration complete');
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Store notice and slots migration failed:', err.message);
        process.exit(1);
    });
}
