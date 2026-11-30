// Fixes the 24 broken product pictures found by the Nov 2026 broken link check. They are in the
// older Products.ImageUrl field (still used by the admin Home Sections screen and deal banners);
// the main pictures (ProductImages) of these products are fine.
//   - 14: the file exists as "<name>.png" but ImageUrl has "<name>" -> corrected name
//   - 10: the file does not exist at all -> the product's own first picture (ProductImages[0])
//
//   node server/tools/fix_product_image_names.js            # shows what would change
//   node server/tools/fix_product_image_names.js --apply    # changes it
//
// Safe: a product is only changed while ImageUrl still holds the exact broken value.
const pool = require('../utils/db');

// ProductID -> [broken ImageUrl, name of the file that exists]
const RENAME = {
    68: ['INDHULEKHA 100ml front', 'INDHULEKHA 100ml front.png'],
    67: ['INDHULEKHA 50ml front', 'INDHULEKHA 50ml front.png'],
    100: ['MAAZA tetra pack front', 'MAAZA tetra pack front.png'],
    101: ['MAAZA 1.2l front', 'MAAZA 1.2l front.png'],
    96: ['SPRITE 20rs front', 'SPRITE 20rs front.png'],
    95: ['THUMSUP 20rs front', 'THUMSUP 20rs front.png'],
    102: ['FROOTI 1.2 l front', 'FROOTI 1.2 l front.png'],
    138: ['HARPIC 200ml front png', 'HARPIC 200ml front png.png'],
    105: ['RIN 500g front', 'RIN 500g front.png'],
    111: ['RIN 25rs front', 'RIN 25rs front.png'],
    108: ['SURF EXCEL 1kg quick front', 'SURF EXCEL 1kg quick front.png'],
    106: ['SURF EXCEL 10rs front', 'SURF EXCEL 10rs front.png'],
    126: ['SURFEXCEL front load 1l frontpng', 'SURFEXCEL front load 1l frontpng.png'],
    135: ['VIM 15rs pouch frontpng', 'VIM 15rs pouch frontpng.png'],
};
// ProductID -> broken ImageUrl (file missing): use the product's first main picture instead
const USE_MAIN_PICTURE = {
    73: 'parachute onion oil front',
    30: 'BOOSSTT FT.png',
    10: 'TAJ MAHAL FT.png',
    11: 'TAJ MAHAL FT.png', // same missing file as #10 (found on the re-check)
    184: 'MARIE GOLD FT 00.png',
    107: 'SURFEXCEL 500g front quick',
    124: 'SURF EXCEL fronl load front 10rs.png',
    128: 'SURF EXCEL 10rs TL pouch.png',
    400: 'NIPPO GOLD FT.png',
    230: 'BADSHAH FT 01.png',
};

const query = (sql, params = []) => new Promise((resolve, reject) => pool.query(sql, params, (e, r) => (e ? reject(e) : resolve(r))));
const apply = process.argv.includes('--apply');
const ids = [...Object.keys(RENAME), ...Object.keys(USE_MAIN_PICTURE)].map(Number);

(async () => {
    let changed = 0;
    const rows = await query('SELECT ProductID, ProductName, ImageUrl, ProductImages FROM Products WHERE ProductID IN (?)', [ids]);
    for (const row of rows) {
        const id = row.ProductID;
        const broken = RENAME[id] ? RENAME[id][0] : USE_MAIN_PICTURE[id];
        if (row.ImageUrl !== broken) { console.log(`#${id} ${row.ProductName}: already changed ("${row.ImageUrl}"), skipped`); continue; }
        let next = null;
        if (RENAME[id]) {
            next = RENAME[id][1];
        } else {
            let images = [];
            try { images = JSON.parse(row.ProductImages || '[]'); } catch (e) { /* none */ }
            next = Array.isArray(images) && typeof images[0] === 'string' && images[0].trim() ? images[0] : null;
            if (!next) { console.log(`#${id} ${row.ProductName}: no main picture to use, skipped (upload one in admin)`); continue; }
        }
        console.log(`#${id} ${row.ProductName}: "${row.ImageUrl}" -> "${next}"`);
        if (apply) await query('UPDATE Products SET ImageUrl = ? WHERE ProductID = ? AND ImageUrl = ?', [next, id, broken]);
        changed += 1;
    }
    console.log(`\n${changed} product(s) ${apply ? 'updated' : 'would be updated (run with --apply)'}`);
    pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
