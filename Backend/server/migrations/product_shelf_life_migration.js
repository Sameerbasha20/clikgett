// Optional "shelf life" text per pack (ProductVariants.ShelfLife, e.g. "6 months"), set by the admin
// next to the optional expiry date. Safe to re-run (runs on every deploy via run_on_start.js).
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function run() {
    const [col] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ProductVariants' AND COLUMN_NAME = 'ShelfLife'`);
    if (col.n) return;
    await query('ALTER TABLE ProductVariants ADD COLUMN ShelfLife VARCHAR(40) NULL');
    console.log('ProductVariants: added ShelfLife');
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Product shelf life migration failed:', err.message);
        process.exit(1);
    });
}
