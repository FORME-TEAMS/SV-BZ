const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/red-list.html', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');

assert.ok(html.includes('/frontend-api.js'));
assert.ok(html.includes('data-retry'));
assert.ok(html.includes('role="status" aria-live="polite"'));
assert.ok(html.includes('role="dialog" aria-modal="true"'));
assert.ok(html.includes('class="red-modal-footer"'));
assert.ok(html.includes('data-go="/compensations"'));
assert.ok(html.includes("AppApi.getJson('/api/red-list')"));
assert.ok(html.includes('AppApi.request(url'));
assert.ok(html.includes("addEventListener('change'"));
assert.ok(html.includes("event.key === 'Escape'"));
assert.ok(!html.includes('<style'));
assert.ok(!html.includes('style='));
assert.ok(!html.includes('.onclick'));
assert.ok(!html.includes('.onchange'));
assert.ok(!html.includes('fetch('));
assert.ok(css.includes('.red-modal-footer'));
assert.ok(css.includes('.red-status.is-error'));

console.log('redListFrontend.smoke.test.js passed');
