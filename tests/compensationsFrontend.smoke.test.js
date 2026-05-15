const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/compensations.html', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');

assert.ok(html.includes('/frontend-api.js'));
assert.ok(html.includes('data-nav-to="/salary"'));
assert.ok(html.includes('role="status" aria-live="polite"'));
assert.ok(html.includes('role="dialog" aria-modal="true"'));
assert.ok(html.includes('aria-labelledby="compModalTitle"'));
assert.ok(html.includes("modal?.classList.add('open')"));
assert.ok(html.includes("overlay?.classList.remove('open')"));
assert.ok(html.includes("AppApi.getJson(`/api/compensations/stats"));
assert.ok(html.includes("AppApi.request('/api/compensations'"));
assert.ok(html.includes("event.key === 'Escape'"));
assert.ok(!html.includes('onclick='));
assert.ok(!html.includes('style.display'));
assert.ok(!html.includes('fetch('));
assert.ok(css.includes('button.mobile-nav-item'));

console.log('compensationsFrontend.smoke.test.js passed');
