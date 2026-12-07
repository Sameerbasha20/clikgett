// Builds server/data/app_texts.json (the texts the admin can change, with the app's built-in text)
// from the customer app's code: every AppText.t('section.name', 'Built-in text') call.
//   node server/tools/extract_app_texts.js            (writes the file)
//   node server/tools/extract_app_texts.js --check    (fails if the file is out of date)
// Rules for the app: the key is 'section.name' (lower case, dots and underscores); the built-in text is
// one plain string literal; values the app fills in are written {like_this} and passed as the third
// argument, e.g. AppText.t('cart.add_more', 'Add ₹{amount} more', {'amount': '49'}).
const fs = require('fs');
const path = require('path');

const APP = path.resolve(__dirname, '../../../Flutter/UserApp/lib');
const OUT = path.resolve(__dirname, '../data/app_texts.json');

// Screen names for the admin, in this order; other sections follow alphabetically.
const SECTIONS = {
    common: 'Everywhere',
    signup: 'Sign-up and login',
    promise: 'Our promise (sign-up)',
    home: 'Home screen',
    search: 'Search',
    product: 'Product page',
    card: 'Product cards',
    flash: 'Flash sale',
    cart: 'Cart',
    checkout: 'Checkout and payment',
    orders: 'My orders',
    tracking: 'Order tracking',
    photo: 'Photo orders',
    wallet: 'ClikGett Cash (wallet)',
    offers: 'Offers and coupons',
    welcome: 'Welcome offer',
    referral: 'Refer and earn',
    membership: 'Membership',
    profile: 'Profile and account',
    address: 'Addresses',
    birthday: 'Birthday',
    whatsapp: 'WhatsApp updates',
    notice: 'Store notices',
    closed: 'Store closed',
    help: 'Help and support',
    empty: 'Empty screens',
};

const words = (s) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function dartFiles(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...dartFiles(p));
        else if (e.name.endsWith('.dart')) out.push(p);
    }
    return out;
}

// AppText.t( 'key' , 'text' ...   (single or double quoted, escapes allowed, no $ interpolation)
const CALL = /AppText\.t\(\s*'([a-z0-9_]+\.[a-z0-9_.]+)'\s*,\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g;

function unescape(s) {
    return s.replace(/\\(.)/g, (m, c) => ({ n: '\n', t: '\t', "'": "'", '"': '"', '\\': '\\', $: '$' }[c] ?? c));
}

function extract() {
    const found = new Map();
    const problems = [];
    for (const file of dartFiles(APP)) {
        const src = fs.readFileSync(file, 'utf8');
        let m;
        CALL.lastIndex = 0;
        while ((m = CALL.exec(src))) {
            // Examples in comments don't count.
            const lineStart = src.lastIndexOf('\n', m.index) + 1;
            if (src.slice(lineStart, m.index).trim().startsWith('//')) continue;
            const key = m[1];
            const raw = m[2] != null ? m[2] : m[3];
            const where = `${path.relative(APP, file)}:${src.slice(0, m.index).split('\n').length}`;
            if (/(^|[^\\])\$/.test(raw)) problems.push(`${where}: ${key} uses $ in the built-in text; use {placeholders}`);
            const text = unescape(raw);
            if (found.has(key) && found.get(key).default !== text) {
                problems.push(`${where}: ${key} has two different built-in texts`);
                continue;
            }
            if (!found.has(key)) {
                const [section, ...rest] = key.split('.');
                found.set(key, { key, section: SECTIONS[section] || words(section), label: words(rest.join(' ').replace(/\./g, ' ')), default: text, where });
            }
        }
    }
    const order = Object.values(SECTIONS);
    const texts = [...found.values()].sort((a, b) => {
        const sa = order.indexOf(a.section) === -1 ? 999 : order.indexOf(a.section);
        const sb = order.indexOf(b.section) === -1 ? 999 : order.indexOf(b.section);
        return sa - sb || a.section.localeCompare(b.section) || a.key.localeCompare(b.key);
    }).map(({ where, ...t }) => t);
    return { texts, problems };
}

if (require.main === module) {
    const { texts, problems } = extract();
    if (problems.length) {
        console.error(problems.join('\n'));
        process.exit(1);
    }
    const json = JSON.stringify({ note: 'Made by server/tools/extract_app_texts.js from the app code. Do not edit by hand.', texts }, null, 1) + '\n';
    if (process.argv.includes('--check')) {
        const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
        if (now !== json) {
            console.error('server/data/app_texts.json is out of date: run node server/tools/extract_app_texts.js');
            process.exit(1);
        }
        console.log(`app_texts.json is up to date (${texts.length} texts)`);
    } else {
        fs.writeFileSync(OUT, json);
        console.log(`${texts.length} texts in ${new Set(texts.map((t) => t.section)).size} sections -> ${path.relative(process.cwd(), OUT)}`);
    }
}

module.exports = { extract };
