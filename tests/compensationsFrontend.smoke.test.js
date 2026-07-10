const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/compensations.html', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');

assert.ok(html.includes('/apiClient.js'));
assert.ok(html.includes('/ui-utils.js'));
assert.ok(!html.includes('/frontend-api.js'));
assert.ok(html.includes('data-nav-to="/salary"'));
assert.ok(html.includes('role="status" aria-live="polite"'));
assert.ok(html.includes('role="dialog" aria-modal="true"'));
assert.ok(html.includes('aria-labelledby="compModalTitle"'));
assert.ok(html.includes("modal?.classList.add('open')"));
assert.ok(html.includes("overlay?.classList.remove('open')"));
assert.ok(html.includes('const apiJson = (url, options = {}) => AppRuntime.apiJson(url, options);'));
assert.ok(html.includes('const withApiAction = (action, options = {}) => AppRuntime.withApiAction(action, options);'));
assert.ok(html.includes('apiJson(`/api/compensations/stats?${params.toString()}`'));
assert.ok(html.includes("apiJson('/api/compensations/meta')"));
assert.ok(html.includes('id="cityFilter"'));
assert.ok(html.includes('id="city"'));
assert.ok(html.includes('data-label="Город"'));
assert.ok(html.includes('Обновление ПО'));
assert.ok(html.includes('Супервайзер МСК'));
assert.ok(html.includes('id="entryType"'));
assert.ok(html.includes('Корректировка'));
assert.ok(html.includes('comp-type-badge'));
assert.ok(html.includes('is-adjustment'));
assert.ok(html.includes('entryType: root.querySelector'));
assert.ok(html.includes('Корректировка сохранена'));
assert.ok(html.includes("apiJson('/api/compensations', { method: 'POST', body: payload })"));
assert.ok(html.includes("loadingText: 'Сохраняем...'"));
assert.ok(html.includes("loadingText: 'Загружаем...'"));
assert.ok(html.includes('salary-table finance-mobile-table'));
assert.ok(html.includes('data-label="ФИО"'));
assert.ok(html.includes("event.key === 'Escape'"));
assert.ok(!html.includes('onclick='));
assert.ok(!html.includes('style.display'));
assert.ok(!html.includes('fetch('));
assert.ok(!html.includes('AppApi.getJson'));
assert.ok(!html.includes('AppApi.request'));
assert.ok(!html.includes('btn.disabled = true'));
assert.ok(!html.includes('btn.disabled = false'));
assert.ok(css.includes('button.mobile-nav-item'));
assert.ok(css.includes('.finance-mobile-table td[data-label]::before'));


assert.ok(html.includes("const ADJUSTMENT_REASONS"), 'frontend should have default adjustment reasons');
assert.ok(html.includes('meta.adjustmentReasons'), 'frontend should read adjustment reasons from meta');
assert.ok(html.includes('function currentReasonList'), 'frontend should switch reason list by entry type');
assert.ok(html.includes('function renderReasonOptions'), 'frontend should render dynamic reason dropdown');
assert.ok(html.includes("#entryType')?.addEventListener('change'"), 'entry type change should rerender reasons');
assert.ok(html.includes('reasonOptions'), 'stats table should use dynamic reason columns');

console.log('compensationsFrontend.smoke.test.js passed');
