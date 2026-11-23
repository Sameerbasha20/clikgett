// Money side of admin edits to a placed order (removing items, changing an item's price).
//
// Rules (same for every edit):
//   - Only the items value changes. The delivery fee, tip, coupon and offer discounts are kept as they
//     were when the order was placed, so an edit never changes the delivery fee by accident.
//   - Lower amount: cash-on-delivery orders collect less at the door; prepaid orders get the difference
//     back (ClikGett Cash or a pending manual refund, as the admin chooses). Any part that the customer
//     paid with ClikGett Cash goes back to the wallet.
//   - Higher amount: only for cash-on-delivery orders (collected at the door). A prepaid order is already
//     paid, so a higher price is refused.
const pool = require('../utils/db');

const q = (sql, params = []) => new Promise((resolve, reject) =>
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

const FINAL_STATUSES = [1, 3, 4, 6]; // delivered, cancelled by store, cancelled, returned

function isPrepaid(order) {
    return String(order.PaymentMethod || '').toUpperCase() !== 'COD';
}

/**
 * What an edit would do, without saving anything (used for the admin preview and by applyChange).
 * @param {object} order   Orders row
 * @param {number} delta   change in the items value (negative = customer pays less)
 * @param {string} resolution 'Wallet Credit' | 'Pending Manual Refund' (prepaid orders only)
 */
function plan(order, delta, resolution = 'Wallet Credit') {
    const d = money(delta);
    const grand = money(order.GrandTotal);
    const walletUsed = money(order.WalletAmount);
    const prepaid = isPrepaid(order);
    const result = {
        ok: true, delta: d, prepaid,
        previousGrandTotal: grand, newGrandTotal: grand,
        newSubTotal: money(Number(order.SubTotal) + d),
        newWalletAmount: walletUsed,
        deliveryFee: money(order.DeliverCharges),
        refundAmount: 0, walletCredit: 0, refundStatus: 'NOT_APPLICABLE',
    };
    if (d > 0) {
        if (prepaid) return { ...result, ok: false, message: 'This order is already paid online, so its amount can only be lowered.' };
        result.newGrandTotal = money(grand + d);
        result.refundStatus = 'COD_COLLECT_MORE';
        return result;
    }
    if (d < 0) {
        const reduce = -d;
        const fromPayable = Math.min(grand, reduce);      // comes off the amount paid / to be paid
        const fromWallet = money(Math.min(walletUsed, reduce - fromPayable)); // was paid with ClikGett Cash
        result.newGrandTotal = money(grand - fromPayable);
        result.newWalletAmount = money(walletUsed - fromWallet);
        if (prepaid) {
            if (resolution === 'Pending Manual Refund') {
                result.refundAmount = money(fromPayable);
                result.walletCredit = fromWallet;
                result.refundStatus = fromPayable > 0 ? 'PENDING_MANUAL_REFUND' : (fromWallet > 0 ? 'WALLET_REFUNDED' : 'NOT_APPLICABLE');
            } else {
                result.refundAmount = money(fromPayable + fromWallet);
                result.walletCredit = money(fromPayable + fromWallet);
                result.refundStatus = result.walletCredit > 0 ? 'WALLET_REFUNDED' : 'NOT_APPLICABLE';
            }
        } else {
            result.walletCredit = fromWallet;
            result.refundAmount = fromWallet;
            result.refundStatus = fromWallet > 0 ? 'COD_ADJUSTED_WALLET_REFUNDED' : 'COD_ADJUSTED';
        }
    }
    return result;
}

/** Saves totals, credits ClikGett Cash if due, and records the adjustment. Returns the plan. */
async function applyChange({ order, delta, resolution, reason, adminId, adjustmentType }) {
    const p = plan(order, delta, resolution);
    if (!p.ok) return p;
    await q('UPDATE Orders SET SubTotal = ?, GrandTotal = ?, WalletAmount = ?, UpdatedAt = NOW() WHERE OrderID = ?',
        [Math.max(0, p.newSubTotal), p.newGrandTotal, p.newWalletAmount, order.OrderID]);
    if (p.walletCredit > 0) {
        await q(`INSERT INTO Wallets (UserID, Amount, Credited_Debited, ContentType, ContentID, Description, CreatedAt)
                 VALUES (?, ?, 1, 5, ?, ?, NOW())`,
            [order.UserID, p.walletCredit, order.OrderID, `Refund for order #${order.OrderID}: ${String(reason).slice(0, 180)}`]);
        await q('UPDATE Users SET WalletAmount = COALESCE(WalletAmount, 0) + ? WHERE UserID = ?', [p.walletCredit, order.UserID]);
    }
    const type = adjustmentType || (p.delta < 0 ? 'deduction' : p.delta > 0 ? 'addition' : 'correction');
    try {
        await logAdjustment({
            OrderID: order.OrderID,
            PreviousAmount: p.previousGrandTotal,
            NewAmount: p.newGrandTotal,
            DifferenceAmount: money(p.newGrandTotal - p.previousGrandTotal),
            AdjustmentType: type,
            Reason: String(reason).slice(0, 500),
            AdminID: adminId || null,
            // older column names kept by some databases
            OriginalAmount: p.previousGrandTotal,
            AdjustedAmount: p.newGrandTotal,
            AdjustmentReason: String(reason).slice(0, 255),
            Resolution: String(p.refundStatus || '').slice(0, 50),
        });
    } catch (err) {
        // The money change is already saved; a logging problem must not undo or block it.
        console.error('[order-edit] could not record the adjustment:', err.message);
    }
    return p;
}

// order_adjustments has had two sets of column names; write the ones this database has.
let adjustmentColumns = null;
async function logAdjustment(values) {
    if (!adjustmentColumns) {
        const cols = await q(`SELECT COLUMN_NAME FROM information_schema.COLUMNS
                               WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_adjustments'`);
        adjustmentColumns = new Set(cols.map((c) => c.COLUMN_NAME));
    }
    const row = {};
    Object.keys(values).forEach((k) => { if (adjustmentColumns.has(k)) row[k] = values[k]; });
    await q('INSERT INTO order_adjustments SET ?, CreatedAt = NOW()', [row]);
}

module.exports = { plan, applyChange, isPrepaid, FINAL_STATUSES, money };
