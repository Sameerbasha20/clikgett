// Texts the customer app shows, changed by the admin (services/AppTexts.js). Only changed texts are
// stored; the app uses its built-in text for the rest. Safe to re-run.
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function run() {
    await query(`CREATE TABLE IF NOT EXISTS AppTexts (
        TextKey VARCHAR(100) NOT NULL PRIMARY KEY,
        Value TEXT NOT NULL,
        UpdatedBy INT NULL,
        UpdatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('App texts migration failed:', err.message);
        process.exit(1);
    });
}
