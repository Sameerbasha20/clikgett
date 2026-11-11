// The customer's one open cart (Carts.isOrderLinked = 1).
//
// Products (Carts.addcart), prints (print store), the bill and the order all look the cart up
// here, so they always use the same cart. A customer can end up with more than one open cart
// (old app versions, a failed order whose cart was given back, two taps at once); those are
// folded into one: the cart with the highest CartID is kept (what the bill always used), the
// other carts' lines and prints move into it, and the emptied carts are removed.
const pool = require('../utils/db');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const lineKey = (i) => `${i.Type || 1}:${i.ProductID}:${i.VariantID || 0}`;

async function mergeInto(keepId, otherIds) {
    const kept = await queryAsync('SELECT * FROM CartItems WHERE CartID = ?', [keepId]);
    const have = new Set(kept.map(lineKey));
    for (const otherId of otherIds) {
        const lines = await queryAsync('SELECT * FROM CartItems WHERE CartID = ?', [otherId]);
        for (const line of lines) {
            // The kept cart's quantity wins when both carts have the same product.
            if (have.has(lineKey(line))) continue;
            await queryAsync('UPDATE CartItems SET CartID = ? WHERE CartItemID = ? AND CartID = ?', [keepId, line.CartItemID, otherId]);
            have.add(lineKey(line));
        }
        await queryAsync("UPDATE PrintJobs SET CartID = ? WHERE CartID = ? AND Status = 'IN_CART'", [keepId, otherId]).catch(() => {});
        await queryAsync('DELETE FROM CartItems WHERE CartID = ?', [otherId]);
        await queryAsync('DELETE FROM Carts WHERE CartID = ? AND isOrderLinked = 1', [otherId]);
    }
}

/** The open cart's CartID, or null when the customer has none. */
async function find(userId) {
    const rows = await queryAsync('SELECT CartID FROM Carts WHERE UserID = ? AND isOrderLinked = 1 ORDER BY CartID DESC', [userId]);
    if (!rows.length) return null;
    const keepId = rows[0].CartID;
    if (rows.length > 1) {
        try {
            await mergeInto(keepId, rows.slice(1).map((r) => r.CartID));
        } catch (err) {
            console.error('[cart] merging open carts failed', userId, err.message);
        }
    }
    return keepId;
}

/** The open cart row (SELECT *), or null. */
async function findRow(userId) {
    const id = await find(userId);
    if (!id) return null;
    const [row] = await queryAsync('SELECT * FROM Carts WHERE CartID = ?', [id]);
    return row || null;
}

/** The open cart's CartID, creating the cart when there is none. */
async function findOrCreate(userId) {
    const existing = await find(userId);
    if (existing) return existing;
    for (let attempt = 0; attempt < 5; attempt++) {
        const cartId = Math.floor(Math.random() * 1999999) + 1000000;
        try {
            await queryAsync('INSERT INTO Carts SET ?', { CartID: cartId, UserID: userId, isOrderLinked: 1 });
            // Two requests at once may both have created one; settle on a single cart.
            return await find(userId);
        } catch (err) {
            if (err.code !== 'ER_DUP_ENTRY') throw err;
        }
    }
    throw new Error('Could not create a cart');
}

module.exports = { find, findRow, findOrCreate };
