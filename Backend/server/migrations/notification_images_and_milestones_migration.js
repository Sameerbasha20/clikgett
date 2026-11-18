// Nov 2026 batch. Safe to re-run (runs on every deploy via run_on_start.js).
//  - UserNotifications.ImageUrl: optional picture (JPG/PNG/WebP or animated GIF) on admin notifications.
//  - UserRewards: one row per customer per milestone reward, so each milestone is paid once
//    (services/MilestoneRewards.js). Created here for databases that never had it.
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function hasColumn(table, column) {
    const [row] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
    return row.n > 0;
}

async function run() {
    if (!(await hasColumn('UserNotifications', 'ImageUrl'))) {
        await query('ALTER TABLE UserNotifications ADD COLUMN ImageUrl VARCHAR(500) NULL');
        console.log('Notifications: added UserNotifications.ImageUrl');
    }

    await query(`
        CREATE TABLE IF NOT EXISTS UserRewards (
            UserRewardID INT NOT NULL AUTO_INCREMENT,
            UserID INT NOT NULL,
            RewardID INT NOT NULL,
            CurrentProgress DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            IsCompleted TINYINT(1) NOT NULL DEFAULT 0,
            IsClaimed TINYINT(1) NOT NULL DEFAULT 0,
            CompletedAt TIMESTAMP NULL DEFAULT NULL,
            ClaimedAt TIMESTAMP NULL DEFAULT NULL,
            CreatedAt TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
            UpdatedAt TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (UserRewardID),
            UNIQUE KEY uk_user_reward (UserID, RewardID),
            KEY RewardID (RewardID)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    console.log('Notification images and milestone rewards migration complete');
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Notification images and milestone rewards migration failed:', err.message);
        process.exit(1);
    });
}
