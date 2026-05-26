const assert = require('assert');
const fs = require('fs');

const tasksHtml = fs.readFileSync('public/tasks.html', 'utf8');
const settingsHtml = fs.readFileSync('public/settings.html', 'utf8');
const settingsJs = fs.readFileSync('public/settings.js', 'utf8');
const consumablesHtml = fs.readFileSync('public/consumables.html', 'utf8');
const redListHtml = fs.readFileSync('public/red-list.html', 'utf8');
const reportAdminHtml = fs.readFileSync('public/report-form-admin.html', 'utf8');
const tasksSmoke = fs.readFileSync('tests/tasksFrontend.smoke.test.js', 'utf8');
const settingsSmoke = fs.readFileSync('tests/settingsFrontend.smoke.test.js', 'utf8');
const mobileChecklist = fs.readFileSync('docs/mobile-ux-checklist.md', 'utf8');

for (const [name, source] of Object.entries({ tasksHtml, settingsHtml, settingsJs, consumablesHtml, redListHtml })) {
  assert.ok(!source.includes('onclick='), `${name} should not use inline onclick`);
  assert.ok(!source.includes('.onclick'), `${name} should not assign .onclick`);
}

assert.ok(settingsJs.includes("document.getElementById('usersBody').addEventListener('click'"));
assert.ok(settingsJs.includes("document.getElementById('zonesBody').addEventListener('click'"));
assert.ok(tasksHtml.includes("el.table.addEventListener('click'"));
assert.ok(consumablesHtml.includes("ctx.els.table.addEventListener('click'"));
assert.ok(redListHtml.includes("ctx.els.table.addEventListener('click'"));
assert.ok(tasksHtml.includes('id="taskTableStatus" role="status" aria-live="polite"'));
assert.ok(tasksHtml.includes('id="importInfo" role="status" aria-live="polite"'));
assert.ok(settingsHtml.includes('id="settingsMessage" role="status" aria-live="polite"'));
assert.ok(settingsHtml.includes('id="zonesMessage" role="status" aria-live="polite"'));
assert.ok(reportAdminHtml.includes('id="pageInfo"') && reportAdminHtml.includes('aria-live="polite"'));
assert.ok(tasksHtml.includes('function closeTaskModal()'));
assert.ok(tasksHtml.includes('lastTaskModalTrigger.focus'));
assert.ok(tasksHtml.includes("event.key==='Escape'"));
assert.ok(consumablesHtml.includes("event.key === 'Escape'"));
assert.ok(redListHtml.includes("event.key === 'Escape'"));
assert.ok(!tasksHtml.includes('style.display'));
assert.ok(!settingsJs.includes('style.display'));
assert.ok(tasksSmoke.includes("assert.ok(!html.includes('onclick='))"));
assert.ok(settingsSmoke.includes("assert.ok(!js.includes('.onclick'))"));
assert.ok(mobileChecklist.includes('2026-05-16 frontend hardening closure'));

console.log('frontendHardeningRoadmapCoverage.test.js passed');
