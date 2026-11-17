// Version 2 membership configuration (admin > Membership). Everything new is off / unlimited by default,
// so existing members keep exactly the benefits they have today until the admin sets these.
//   MembershipPlans: Description, Benefits (JSON list), Color, ImageUrl, SortOrder, Archived,
//                    MemberFreeDeliveryMinOrder, MaxCashbackPerOrder, FreeDeliveriesPerCycle
//   UserMemberships: Source (purchase / admin), AdminNote, ChangedByAdminID, CancelledAt
//   Orders:          MemberFreeDelivery (delivery waived by membership; counts toward FreeDeliveriesPerCycle)
//   membership_category_discounts: % off whole categories for a plan
// (The older DiscountPercentage / FreeDeliveryMinOrder plan columns were never applied and are left alone.)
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

const COLUMNS = {
    MembershipPlans: [
        ['Description', 'VARCHAR(500) NULL'],
        ['Benefits', 'TEXT NULL'],
        ['Color', 'VARCHAR(20) NULL'],
        ['ImageUrl', 'VARCHAR(500) NULL'],
        ['SortOrder', 'INT NOT NULL DEFAULT 0'],
        ['Archived', 'TINYINT(1) NOT NULL DEFAULT 0'],
        ['MemberFreeDeliveryMinOrder', 'DECIMAL(10,2) NULL'],
        ['MaxCashbackPerOrder', 'DECIMAL(10,2) NULL'],
        ['FreeDeliveriesPerCycle', 'INT NULL'],
    ],
    UserMemberships: [
        ['Source', "VARCHAR(20) NOT NULL DEFAULT 'purchase'"],
        ['AdminNote', 'VARCHAR(255) NULL'],
        ['ChangedByAdminID', 'INT NULL'],
        ['CancelledAt', 'DATETIME NULL'],
    ],
    Orders: [
        ['MemberFreeDelivery', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ],
};

async function run() {
    for (const [table, cols] of Object.entries(COLUMNS)) {
        for (const [name, type] of cols) {
            if (!(await hasColumn(table, name))) {
                await query(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
                console.log(`Membership v2: added ${table}.${name}`);
            }
        }
    }
    await query(`CREATE TABLE IF NOT EXISTS membership_category_discounts (
        ID INT AUTO_INCREMENT PRIMARY KEY,
        PlanID INT NOT NULL,
        CategoryID INT NOT NULL,
        DiscountPercent DECIMAL(5,2) NOT NULL,
        Status TINYINT(1) NOT NULL DEFAULT 1,
        CreatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        UpdatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_plan_category (PlanID, CategoryID)
    )`);
    console.log('Membership v2 migration complete');
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Membership v2 migration failed:', err.message);
        process.exit(1);
    });
}
