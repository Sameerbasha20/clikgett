// Who the welcome offer and each coupon are for (services/Audience.js), and coupon use limits.
// Safe to re-run (runs on every deploy via run_on_start.js).
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function addColumn(table, name, type) {
    const [col] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, name]);
    if (!col.n) {
        await query(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
        console.log(`${table}: added ${name}`);
    }
}

async function run() {
    await addColumn('WelcomeOffer', 'AudienceJson', 'TEXT NULL');
    await addColumn('PromoCodes', 'AudienceJson', 'TEXT NULL');
    // NULL = no limit. Cancelled and returned orders give the use back.
    await addColumn('PromoCodes', 'MaxUsesPerUser', 'INT NULL');
    await addColumn('PromoCodes', 'MaxUsesTotal', 'INT NULL');
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Audience targeting migration failed:', err.message);
        process.exit(1);
    });
}
