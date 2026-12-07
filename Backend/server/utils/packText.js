'use strict';
// Pack sizes are stored as text (ProductVariants.metricvalue), so "0.500" or "50.000" can come
// straight from the admin form. Customers should see "0.5 kg" and "50 gms".

/** "50.000" -> "50", "0.500" -> "0.5", "1.25" -> "1.25", "500" -> "500". */
function tidyNumber(value) {
    const s = String(value == null ? '' : value).trim();
    return /^\d+\.\d*$/.test(s) ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** "0.5 kg" from ("0.500", "kg"); '' when there is no pack size. */
function packText(value, type) {
    return [tidyNumber(value), String(type == null ? '' : type).trim()].filter(Boolean).join(' ');
}

/** The same in SQL, for queries that return a ready Unit column: packSql('v') */
function packSql(alias) {
    const v = `TRIM(${alias}.metricvalue)`;
    return `TRIM(CONCAT(TRIM(TRAILING '.' FROM IF(${v} REGEXP '^[0-9]+[.][0-9]*$', TRIM(TRAILING '0' FROM ${v}), ${v})), ' ', COALESCE(${alias}.metrictype, '')))`;
}

module.exports = { tidyNumber, packText, packSql };
