// V2: a notification asking new customers to add their birthday (services/CustomerRewards.js
// askBirthdays). Admin → Settings → Rewards. Safe to re-run.
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});
const column = async (table, name) => (await query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, name])).length > 0;

async function run() {
    const add = [
        ['CustomerRewardSettings', 'BirthdayPromptEnabled', 'TINYINT(1) NOT NULL DEFAULT 1'],
        ['CustomerRewardSettings', 'BirthdayPromptAfterMinutes', 'INT NOT NULL DEFAULT 10'],
        ['CustomerRewardSettings', 'BirthdayPromptTitle', 'VARCHAR(120) NULL'],
        ['CustomerRewardSettings', 'BirthdayPromptMessage', 'VARCHAR(300) NULL'],
        // When the prompt went out; customers who signed up before this release are never asked.
        ['Users', 'BirthdayPromptAt', 'DATETIME NULL'],
    ];
    for (const [table, name, type] of add) {
        if (!(await column(table, name))) await query(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Birthday prompt migration failed:', err.message);
        process.exit(1);
    });
}
