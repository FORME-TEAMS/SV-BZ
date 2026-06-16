const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/consumables.html', 'utf8');

assert.ok(html.includes('/apiClient.js'));
assert.ok(html.includes('/ui-utils.js'));
assert.ok(!html.includes('/frontend-api.js'));
assert.ok(html.includes('/url-state.js'));
assert.ok(html.includes('finance-mobile-table'));
assert.ok(html.includes('data-label="Город"'));
assert.ok(html.includes('data-label="Что выдано"'));
assert.ok(html.includes('data-actions'));
assert.ok(html.includes('data-export type="button"'));
assert.ok(html.includes('function consumablesExportUrl(ctx)'));
assert.ok(html.includes("params.set('q', query)"));
assert.ok(html.includes("params.set('city', ctx.els.cityFilter.value)"));
assert.ok(html.includes("params.set('status', ctx.els.statusFilter.value)"));
assert.ok(html.includes("apiJson('/api/consumables/meta')"));
assert.ok(html.includes("window.UrlState?.read(['cq','cc','cs','cso'])"));
assert.ok(html.includes('exportConsumablesCsv(ctx)'));
assert.ok(html.includes('const apiJson = (url, options = {}) => AppRuntime.apiJson(url, options);'));
assert.ok(html.includes('const withApiAction = (action, options = {}) => AppRuntime.withApiAction(action, options);'));
assert.ok(html.includes("ctx.els.table.addEventListener('change'"));
assert.ok(html.includes("ctx.els.table.addEventListener('click'"));
assert.ok(html.includes("event.target.closest('[data-status-id]')"));
assert.ok(html.includes("event.target.closest('[data-delete]')"));
assert.ok(html.includes("loadingText: 'Удаляем...'"));
assert.ok(html.includes(": 'Добавляем...'"));
assert.ok(html.includes('role="status" aria-live="polite"'));
assert.ok(!html.includes('onclick='));
assert.ok(!html.includes('fetch('));
assert.ok(!html.includes('AppApi.getJson'));
assert.ok(!html.includes("querySelectorAll('[data-status-id]')"));
assert.ok(!html.includes("querySelectorAll('[data-delete]')"));

console.log('consumablesFrontend.smoke.test.js passed');
