// Texts the customer app shows, changeable from the admin (Admin > App Texts) without a new app version.
//
// The app has every text built in, as AppText.t('key', 'default text'). The list of keys with their
// built-in text is server/data/app_texts.json, made from the app's code by
// server/tools/extract_app_texts.js (run it after adding texts to the app). The admin's changes are
// stored in the AppTexts table; the app downloads only the changed texts (GET /api/app-texts) and
// uses its built-in text for everything else, so an empty table means the app looks as shipped.
const pool = require('../utils/db');
const registry = require('../data/app_texts.json');

const queryAsync = (sql, params = []) => new Promise((resolve, reject) => {
    pool.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

const MAX_LENGTH = 2000;
const byKey = new Map(registry.texts.map((t) => [t.key, t]));

/** {placeholders} a text uses, e.g. "Add ₹{amount} more" -> ["amount"]. */
const placeholders = (s) => [...new Set((String(s || '').match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) || []))].sort();

let cache = null; // { at, texts, version }
const CACHE_MS = 30 * 1000;

/** The admin's changes: { key: text } and a version that changes whenever any text changes. */
async function changed() {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache;
    const rows = await queryAsync('SELECT TextKey, Value, UNIX_TIMESTAMP(UpdatedAt) AS T FROM AppTexts');
    const texts = {};
    let version = 0;
    for (const r of rows) {
        if (!byKey.has(r.TextKey)) continue; // a text the app no longer has
        texts[r.TextKey] = r.Value;
        version = Math.max(version, Number(r.T) || 0);
    }
    const hash = require('crypto').createHash('md5').update(JSON.stringify(texts)).digest('hex').slice(0, 8);
    cache = { at: Date.now(), texts, version: `${version}-${Object.keys(texts).length}-${hash}` };
    return cache;
}

/** Every text for the admin, grouped by screen, with the built-in text and the current one. */
async function forAdmin() {
    const { texts } = await changed().catch(() => ({ texts: {} }));
    const sections = [];
    const index = new Map();
    for (const t of registry.texts) {
        if (!index.has(t.section)) {
            index.set(t.section, { name: t.section, texts: [] });
            sections.push(index.get(t.section));
        }
        index.get(t.section).texts.push({
            key: t.key,
            label: t.label,
            default: t.default,
            value: texts[t.key] != null ? texts[t.key] : t.default,
            changed: texts[t.key] != null,
            placeholders: placeholders(t.default),
        });
    }
    return { sections, total: registry.texts.length, changed: Object.keys(texts).length };
}

/**
 * Saves the admin's texts: { key: text }. Text equal to the built-in one (or empty) goes back to the
 * built-in text. Returns an error message or null.
 */
async function save(input, adminId) {
    const entries = Object.entries(input || {});
    if (!entries.length) return 'Nothing to save.';
    for (const [key, raw] of entries) {
        const t = byKey.get(key);
        if (!t) return `Unknown text: ${key}`;
        const value = raw == null ? '' : String(raw);
        if (value.length > MAX_LENGTH) return `"${t.label}" can be at most ${MAX_LENGTH} characters.`;
        // The app fills {placeholders} in; a missing one would show a blank, an unknown one would show "{x}".
        if (value.trim() && placeholders(value).join() !== placeholders(t.default).join()) {
            const need = placeholders(t.default);
            return need.length
                ? `"${t.label}" must keep ${need.join(', ')} exactly as written (the app fills them in).`
                : `"${t.label}" can't use {curly brackets}.`;
        }
    }
    for (const [key, raw] of entries) {
        const value = raw == null ? '' : String(raw);
        const t = byKey.get(key);
        if (!value.trim() || value === t.default) {
            await queryAsync('DELETE FROM AppTexts WHERE TextKey = ?', [key]);
        } else {
            await queryAsync(
                `INSERT INTO AppTexts (TextKey, Value, UpdatedBy) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE Value = VALUES(Value), UpdatedBy = VALUES(UpdatedBy), UpdatedAt = CURRENT_TIMESTAMP`,
                [key, value, adminId || null]);
        }
    }
    cache = null;
    return null;
}

module.exports = { changed, forAdmin, save, placeholders, registry };
