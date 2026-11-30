// Fixes product pictures whose stored file name lost its extension (found by the Nov 2026 broken
// link check): the file is on S3/CloudFront as "<name>.png" but Products.ProductImages has "<name>",
// so the app shows a broken picture.
//
//   node server/tools/fix_product_image_names.js            # shows what would change
//   node server/tools/fix_product_image_names.js --apply    # changes it
//
// Safe to run again: only exact old names are replaced.
const pool = require('../utils/db');

// ProductID -> [stored name, name of the file that exists]
const FIXES = {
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

const query = (sql, params = []) => new Promise((resolve, reject) => pool.query(sql, params, (e, r) => (e ? reject(e) : resolve(r))));
const apply = process.argv.includes('--apply');

// A stored entry may be a bare name or a full/portable address ending in the name.
const fixEntry = (entry, from, to) => {
    if (typeof entry !== 'string') return entry;
    const cut = entry.lastIndexOf('/') + 1;          // keep everything up to the file name
    const last = entry.slice(cut);
    let name = last;
    try { name = decodeURIComponent(last); } catch (e) { /* keep as is */ }
    if (name !== from) return entry;
    return entry.slice(0, cut) + (last.includes('%') ? encodeURIComponent(to) : to);
};

(async () => {
    let changed = 0;
    for (const [id, [from, to]] of Object.entries(FIXES)) {
        const [row] = await query('SELECT ProductID, ProductName, ProductImages FROM Products WHERE ProductID = ?', [id]);
        if (!row) { console.log(`#${id}: product not found`); continue; }
        let images;
        try { images = JSON.parse(row.ProductImages || '[]'); } catch (e) { console.log(`#${id}: images are not a list, skipped`); continue; }
        const next = Array.isArray(images) ? images.map((x) => fixEntry(x, from, to)) : images;
        if (JSON.stringify(next) === JSON.stringify(images)) { console.log(`#${id} ${row.ProductName}: nothing to change`); continue; }
        console.log(`#${id} ${row.ProductName}:\n   ${JSON.stringify(images)}\n-> ${JSON.stringify(next)}`);
        if (apply) await query('UPDATE Products SET ProductImages = ? WHERE ProductID = ?', [JSON.stringify(next), id]);
        changed += 1;
    }
    console.log(`\n${changed} product(s) ${apply ? 'updated' : 'would be updated (run with --apply)'}`);
    pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
