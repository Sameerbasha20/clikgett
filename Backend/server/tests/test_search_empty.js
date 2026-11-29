// The app re-runs the last search after a cart change; with no search text it calls
// /products/search/ and showed "Error" when that was a 404.
//   API_URL=http://127.0.0.1:5001/api node server/tests/test_search_empty.js
const BASE = (process.env.API_URL || 'http://127.0.0.1:5001/api').replace(/\/$/, '');
(async () => {
    const results = [];
    const check = (n, ok, d = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  (' + d + ')' : ''}`); };
    for (const path of ['/products/search/', '/products/search']) {
        const r = await fetch(BASE + path); const j = await r.json().catch(() => null);
        check(`${path} answers an empty list`, r.status === 200 && j && j.Status === 1 && Array.isArray(j.Products) && j.Products.length === 0, `${r.status} ${JSON.stringify(j)}`);
    }
    const r = await fetch(BASE + '/products/search/rice'); const j = await r.json().catch(() => null);
    check('a real search still works', j && j.Status === 1 && Array.isArray(j.Products));
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} passed`);
    process.exit(passed === results.length ? 0 : 1);
})();
