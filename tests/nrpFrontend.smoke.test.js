const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/nrp.html', 'utf8');
const js = fs.readFileSync('public/nrp.js', 'utf8');

assert.ok(html.includes('id="uploadModalCard" role="dialog" aria-modal="true"'));
assert.ok(html.includes('id="editFormCard" role="dialog" aria-modal="true"'));
assert.ok(html.includes('id="nrpUploadModalTitle"'));
assert.ok(html.includes('id="nrpEditModalTitle"'));
assert.ok(html.includes('.nrp-modal-overlay.open { display:block; }'));
assert.ok(html.includes('.nrp-drawer.open { display:block; }'));
assert.ok(js.includes("el.classList.toggle('open', !shouldHide)"));
assert.ok(js.includes("if (event.key !== 'Escape') return;"));
assert.ok(js.includes("const actions = ["));
assert.ok(js.includes('rememberNrpTrigger(event);'));
assert.ok(js.includes('async function updateNrpRecord(displayNumber, payload)'));
assert.ok(js.includes('await AppApi.request(`/api/nrp/${encodeURIComponent(displayNumber)}`'));
assert.ok(js.includes('await withNrpAction(async () => {'));
assert.ok(js.includes('function updateNrpPaginationInfo()'));
assert.ok(js.includes("setTableStatus(`Показано записей: ${filtered.length}`)"));
assert.ok(js.includes("setTableStatus(`Ошибка загрузки: ${e?.message || 'неизвестно'}`)"));
assert.ok(!js.includes('.onclick'));

console.log('nrpFrontend.smoke.test.js passed');
