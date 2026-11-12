// Orders.DeliverySaved: the delivery fee the customer did not pay because of free delivery,
// so "You have saved" in the profile can include it. Safe to re-run (run_on_start.js).
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function run() {
    const [col] = await query(
        `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND COLUMN_NAME = 'DeliverySaved'`);
    if (!col.n) {
        await query('ALTER TABLE Orders ADD COLUMN DeliverySaved DECIMAL(10,2) NOT NULL DEFAULT 0');
        console.log('Orders: added DeliverySaved');
    }
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Delivery saved migration failed:', err.message);
        process.exit(1);
    });
}
