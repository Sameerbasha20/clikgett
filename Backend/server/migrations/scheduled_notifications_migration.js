// Scheduled push notifications (services/ScheduledPushes.js). Safe to re-run.
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function run() {
    // Times are India time. RepeatType: once (SendDate), daily, weekly (Days: 0=Sun ... 6=Sat).
    // Status: 1 on, 0 paused, 2 sent (once), 9 deleted.
    await query(`CREATE TABLE IF NOT EXISTS ScheduledNotifications (
        ID INT AUTO_INCREMENT PRIMARY KEY,
        Title VARCHAR(65) NOT NULL,
        Message VARCHAR(500) NOT NULL,
        ImageUrl VARCHAR(500) NULL,
        PushImageUrl VARCHAR(600) NULL,
        AudienceJson TEXT NULL,
        RepeatType VARCHAR(10) NOT NULL DEFAULT 'once',
        SendDate DATE NULL,
        Days VARCHAR(20) NULL,
        SendTime CHAR(5) NOT NULL,
        StartDate DATE NULL,
        EndDate DATE NULL,
        Status TINYINT NOT NULL DEFAULT 1,
        LastSentKey VARCHAR(20) NULL,
        LastSentAt DATETIME NULL,
        LastSentCount INT NOT NULL DEFAULT 0,
        TotalSent INT NOT NULL DEFAULT 0,
        CreatedBy INT NULL,
        CreatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UpdatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_status (Status)
    )`);
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Scheduled notifications migration failed:', err.message);
        process.exit(1);
    });
}
