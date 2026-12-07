// A phone's push token kept on more than one account made broadcasts arrive twice on that phone.
// Keep each token only on the account that saved it last (latest UpdatedAt). Safe to re-run; new
// saves release the token from other accounts (controllers/Users.js releaseTokenFromOthers).
const pool = require('../utils/db');

const query = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

async function run() {
    const r = await query(`
        UPDATE Users u
          JOIN (SELECT FCMToken, MAX(CONCAT(DATE_FORMAT(COALESCE(UpdatedAt, CreatedAt, '1970-01-01'), '%Y%m%d%H%i%s'), LPAD(UserID, 12, '0'))) AS Keeper
                  FROM Users
                 WHERE FCMToken IS NOT NULL AND FCMToken NOT IN ('', 'NA')
                 GROUP BY FCMToken HAVING COUNT(*) > 1) d ON d.FCMToken = u.FCMToken
           SET u.FCMToken = 'NA'
         WHERE CONCAT(DATE_FORMAT(COALESCE(u.UpdatedAt, u.CreatedAt, '1970-01-01'), '%Y%m%d%H%i%s'), LPAD(u.UserID, 12, '0')) <> d.Keeper`);
    if (r.affectedRows) console.log(`Push tokens: removed ${r.affectedRows} duplicate(s) from older accounts`);
}

module.exports = { run };

if (require.main === module) {
    run().then(() => process.exit(0)).catch((err) => {
        console.error('Push token dedupe failed:', err.message);
        process.exit(1);
    });
}
