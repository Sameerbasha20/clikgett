// Adds live deal info to product lists so the app shows the same price the
// cart will charge:
//   variant.SalePrice  flash-sale unit price (only when lower than OfferPrice)
//   product.Deal       { SaleName, EndDate } of the running flash sale
//   product.BulkTiers  buy-more tiers [{ VariantID|null, MinQuantity, MaxQuantity, Price }]
//                      (Min == Max: bundle, Price is the total; otherwise Price is per item)
// The pricing rules mirror PricingEngine.calculateLinePrice.
const pool = require('../utils/db');
const requestContext = require('../utils/requestContext');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

// Flash-sale price: the discount comes off the MRP, and counts only below the offer price.
const salePrice = (mrp, offerPrice, sale) => {
    const offer = parseFloat(offerPrice) || 0;
    const base = parseFloat(mrp) || offer;
    const value = parseFloat(sale.DiscountValue) || 0;
    if (!(base > 0) || !(value > 0)) return null;
    const discount = sale.DiscountType === 'percentage' ? (base * value) / 100 : sale.DiscountType === 'flat' ? value : 0;
    const price = Math.max(0, Math.round((base - discount) * 100) / 100);
    return price < (offer || base) ? price : null;
};

async function attachDeals(products) {
    const list = Array.isArray(products) ? products : [];
    const ids = [...new Set(list.map((p) => parseInt(p.ProductID, 10)).filter((n) => n > 0))];
    if (!ids.length) return list;
    const [sales, tiers, chilled, compare] = await Promise.all([
        queryAsync(
            `SELECT s.SaleName, s.DiscountType, s.DiscountValue, s.EndDate, si.ProductID, si.MaxQtyPerOrder
               FROM Sales s JOIN SaleItems si ON si.SaleID = s.SaleID
              WHERE si.ProductID IN (?) AND s.Status = 1 AND s.StartDate <= NOW() AND s.EndDate >= NOW()
              ORDER BY s.CreatedAt DESC`,
            [ids]
        ).catch(() => []),
        queryAsync(
            `SELECT ProductID, VariantID, MinQuantity, MaxQuantity, Price FROM buy_more_config
              WHERE ProductID IN (?) AND Status = 1
                AND (StartDate IS NULL OR StartDate <= NOW()) AND (EndDate IS NULL OR EndDate >= NOW())
              ORDER BY MinQuantity ASC`,
            [ids]
        ).catch(() => []),
        queryAsync('SELECT ProductID FROM Products WHERE ProductID IN (?) AND IsChilled = 1', [ids]).catch(() => []),
        queryAsync('SELECT ProductID, PercentLower FROM ProductPriceCompare WHERE ProductID IN (?) AND Status = 1', [ids]).catch(() => []),
    ]);
    const chilledIds = new Set(chilled.map((r) => Number(r.ProductID)));
    const lowerPct = new Map(compare.map((r) => [Number(r.ProductID), Number(r.PercentLower)]));
    for (const p of list) {
        p.IsChilled = chilledIds.has(Number(p.ProductID)) ? 1 : 0;
        // "Our app: 40% lower" (set in admin > Price Compare); null = no tag.
        p.PriceCompareLowerPct = lowerPct.get(Number(p.ProductID)) || null;
        const sale = sales.find((s) => s.ProductID == p.ProductID);
        p.Deal = null;
        if (sale) {
            let any = false;
            (p.ProductVariants || []).forEach((v) => {
                const price = salePrice(v.Price, v.OfferPrice || v.Price, sale);
                v.SalePrice = price;
                if (price != null) any = true;
            });
            if (any) p.Deal = { SaleName: sale.SaleName, EndDate: sale.EndDate, MaxQtyPerOrder: parseInt(sale.MaxQtyPerOrder, 10) || null };
        }
        p.BulkTiers = tiers
            .filter((t) => t.ProductID == p.ProductID)
            .map((t) => ({ VariantID: t.VariantID || null, MinQuantity: t.MinQuantity, MaxQuantity: t.MaxQuantity, Price: parseFloat(t.Price) }));
        // Max Saver packs (buy-more tiers or a "buy 2" price) are limited only by stock, not by maxQty.
        (p.ProductVariants || []).forEach((v) => {
            v.IsMaxSaver = isMaxSaver(v, p.BulkTiers) ? 1 : 0;
        });
    }
    await attachMemberPrices(list, ids);
    return list;
}

// Membership prices, mirroring PricingEngine.calculateLinePrice:
//   product.MemberOffer  { PlanName, Price } cheapest plan price, shown to everyone as a teaser
//   variant.MemberPrice  the signed-in member's own plan price (only when below OfferPrice)
// Products with a no_membership restriction (product or category) get neither.
async function attachMemberPrices(list, ids) {
    const userId = requestContext.userId();
    const catIds = [...new Set(list.map((p) => parseInt(p.CategoryID, 10)).filter((n) => n > 0))];
    const [offers, restricted, membership, catDiscounts] = await Promise.all([
        queryAsync(
            `SELECT mpp.ProductID, mpp.PlanID, mpp.MembershipPrice, mp.PlanName
               FROM membership_product_prices mpp JOIN MembershipPlans mp ON mp.PlanID = mpp.PlanID AND mp.Status = 1
              WHERE mpp.ProductID IN (?) AND mpp.Status = 1 AND mpp.MembershipPrice > 0`,
            [ids]
        ).catch(() => []),
        queryAsync(
            `SELECT ProductID, CategoryID FROM product_restrictions
              WHERE Status = 1 AND RestrictionType IN ('no_membership', 'membership_excluded')
                AND (ProductID IN (?) OR CategoryID IS NOT NULL)`,
            [ids]
        ).catch(() => []),
        userId ? require('./PricingEngine').getUserActiveMembership(userId).catch(() => null) : null,
        catIds.length ? queryAsync(
            `SELECT d.PlanID, d.CategoryID, d.DiscountPercent, mp.PlanName
               FROM membership_category_discounts d JOIN MembershipPlans mp ON mp.PlanID = d.PlanID AND mp.Status = 1
              WHERE d.Status = 1 AND d.CategoryID IN (?)`, [catIds]).catch(() => []) : [],
    ]);
    const pctOff = (price, pct) => Math.round((parseFloat(price) || 0) * (1 - (parseFloat(pct) || 0) / 100) * 100) / 100;
    for (const p of list) {
        const excluded = restricted.some((r) => (r.ProductID && r.ProductID == p.ProductID) || (r.CategoryID && r.CategoryID == p.CategoryID));
        const rows = excluded ? [] : offers.filter((o) => o.ProductID == p.ProductID);
        const cats = excluded ? [] : catDiscounts.filter((d) => d.CategoryID == p.CategoryID);
        // Teaser: cheapest plan price, from a product member price or a plan's category discount on the first pack.
        const firstOffer = (p.ProductVariants && p.ProductVariants[0]) ? (p.ProductVariants[0].OfferPrice || p.ProductVariants[0].Price) : null;
        const candidates = [
            ...rows.map((o) => ({ PlanName: o.PlanName, Price: parseFloat(o.MembershipPrice) })),
            ...(firstOffer ? cats.map((d) => ({ PlanName: d.PlanName, Price: pctOff(firstOffer, d.DiscountPercent) })) : []),
        ].filter((c) => c.Price > 0);
        const cheapest = candidates.reduce((best, c) => (!best || c.Price < best.Price ? c : best), null);
        p.MemberOffer = cheapest || null;
        const mine = membership ? rows.find((o) => o.PlanID == membership.PlanID) : null;
        const myCat = membership ? cats.find((d) => d.PlanID == membership.PlanID) : null;
        (p.ProductVariants || []).forEach((v) => {
            const offer = parseFloat(v.OfferPrice || v.Price) || 0;
            // Same rule as the cart: the lower of the product member price and the plan's category discount.
            const options = [mine ? parseFloat(mine.MembershipPrice) : null, myCat ? pctOff(offer, myCat.DiscountPercent) : null]
                .filter((x) => x != null && x > 0);
            const price = options.length ? Math.min(...options) : null;
            v.MemberPrice = price != null && price < offer ? price : null;
        });
    }
}

// A pack is "Max Saver" when it has a "buy 2" price or an active buy-more tier for the pack
// (or for the whole product). Same rule the app uses for its BUY MORE, SAVE MORE sheet.
function isMaxSaver(variant, productTiers) {
    if ((parseFloat(variant.Buy2Price) || 0) > 0) return true;
    return (productTiers || []).some((t) => !t.VariantID || t.VariantID == variant.VariantID);
}

/**
 * Per-order quantity limit for cart lines.
 * Max Saver packs: stock only. Other packs: the admin's maxQty (when set above 0) and stock.
 * @param {Array<{ProductID, VariantID, Buy2Price, maxQty, AvailableQty}>} items
 * @returns {Promise<Map<string, {limit:number, isMaxSaver:boolean, maxQty:number|null}>>} keyed by VariantID
 */
async function quantityLimits(items) {
    const list = (items || []).filter((i) => parseInt(i.ProductID, 10) > 0);
    const ids = [...new Set(list.map((i) => parseInt(i.ProductID, 10)))];
    const tiers = ids.length ? await queryAsync(
        `SELECT ProductID, VariantID FROM buy_more_config
          WHERE ProductID IN (?) AND Status = 1
            AND (StartDate IS NULL OR StartDate <= NOW()) AND (EndDate IS NULL OR EndDate >= NOW())`, [ids]).catch(() => []) : [];
    const out = new Map();
    for (const i of list) {
        const saver = isMaxSaver(i, tiers.filter((t) => t.ProductID == i.ProductID));
        const stock = Math.max(0, parseInt(i.AvailableQty, 10) || 0);
        const maxQty = parseInt(i.maxQty, 10) > 0 ? parseInt(i.maxQty, 10) : null;
        out.set(String(i.VariantID), { isMaxSaver: saver, maxQty, limit: saver || !maxQty ? stock : Math.min(stock, maxQty) });
    }
    return out;
}

/** Product ids with bulk prices (buy-more slabs or a "buy 2" price). */
async function bulkDealProductIds() {
    const rows = await queryAsync(
        `SELECT DISTINCT b.ProductID FROM buy_more_config b
           WHERE b.Status = 1 AND (b.StartDate IS NULL OR b.StartDate <= NOW()) AND (b.EndDate IS NULL OR b.EndDate >= NOW())
         UNION
         SELECT DISTINCT v.ProductID FROM ProductVariants v WHERE v.status = 1 AND v.Buy2Price > 0 AND v.AvailableQty > 0`
    );
    return rows.map((r) => r.ProductID);
}

module.exports = { attachDeals, bulkDealProductIds, salePrice, quantityLimits, isMaxSaver };
