// Dec 2026 admin updates. Safe to re-run (runs on every deploy via run_on_start.js).
// - OrderItems.DealNote / DealSaving: the "buy more, save more" deal applied to a line and
//   how much it saved against the normal offer price (shown under the product in admin).
// - Rewards.Period / MinOrderValue / StartDate / EndDate: milestones counted over a week,
//   month or year (or all time), with an optional minimum order value and active dates.
// - UserRewards.PeriodKey: a weekly/monthly/yearly milestone is paid once per period
//   ('all' for all-time milestones, so existing rows keep meaning "paid once").
// - StoreClosures: closures planned ahead (a holiday, several days, a few hours).
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const hasColumn = async (table, column) => {
    const [r] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return r.n > 0;
};
const hasTable = async (table) => {
    const [r] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
    return r.n > 0;
};
const indexColumns = async (table, index) => (await query(
    `SELECT COLUMN_NAME FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? ORDER BY SEQ_IN_INDEX`, [table, index]))
    .map((r) => r.COLUMN_NAME);

async function run() {
    if (!(await hasColumn('OrderItems', 'DealNote'))) {
        await query('ALTER TABLE OrderItems ADD COLUMN DealNote VARCHAR(200) NULL, ADD COLUMN DealSaving DECIMAL(10,2) NULL');
        console.log('OrderItems: added DealNote, DealSaving');
    }

    if (await hasTable('Rewards')) {
        if (!(await hasColumn('Rewards', 'Period'))) {
            await query(`ALTER TABLE Rewards
                ADD COLUMN Period VARCHAR(10) NOT NULL DEFAULT 'lifetime',
                ADD COLUMN MinOrderValue DECIMAL(10,2) NULL,
                ADD COLUMN StartDate DATE NULL,
                ADD COLUMN EndDate DATE NULL`);
            console.log('Rewards: added Period, MinOrderValue, StartDate, EndDate');
        }
    }

    if (await hasTable('UserRewards')) {
        if (!(await hasColumn('UserRewards', 'PeriodKey'))) {
            await query("ALTER TABLE UserRewards ADD COLUMN PeriodKey VARCHAR(16) NOT NULL DEFAULT 'all'");
            console.log('UserRewards: added PeriodKey');
        }
        const cols = await indexColumns('UserRewards', 'uk_user_reward');
        if (cols.length && !cols.includes('PeriodKey')) {
            // Add the new key first so a duplicate can never slip in between.
            const has = (await indexColumns('UserRewards', 'uk_user_reward_period')).length > 0;
            if (!has) await query('ALTER TABLE UserRewards ADD UNIQUE KEY uk_user_reward_period (UserID, RewardID, PeriodKey)');
            await query('ALTER TABLE UserRewards DROP INDEX uk_user_reward');
            console.log('UserRewards: unique per user, milestone and period');
        } else if (!cols.length && !(await indexColumns('UserRewards', 'uk_user_reward_period')).length) {
            await query('ALTER TABLE UserRewards ADD UNIQUE KEY uk_user_reward_period (UserID, RewardID, PeriodKey)');
        }
    }

    // Welcome offer as cashback: the amount to pay on delivery, and when it was paid.
    if (!(await hasColumn('Orders', 'WelcomeCashback'))) {
        await query('ALTER TABLE Orders ADD COLUMN WelcomeCashback DECIMAL(10,2) NULL, ADD COLUMN WelcomeCashbackPaidAt DATETIME NULL');
        console.log('Orders: added WelcomeCashback, WelcomeCashbackPaidAt');
    }

    await query(`CREATE TABLE IF NOT EXISTS StoreClosures (
        ClosureID INT AUTO_INCREMENT PRIMARY KEY,
        StartAt DATETIME NOT NULL COMMENT 'UTC',
        EndAt DATETIME NOT NULL COMMENT 'UTC',
        Reason VARCHAR(120) NULL,
        Status TINYINT NOT NULL DEFAULT 1,
        CreatedBy INT NULL,
        CreatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_closure_window (Status, StartAt, EndAt)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Deals / milestones / closures migration failed:', err.message);
        process.exit(1);
    });
}
