const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/tasks.html', 'utf8');

assert.ok(html.includes('/apiClient.js'));
assert.ok(html.includes('/ui-utils.js'));
assert.ok(!html.includes('/frontend-api.js'));
assert.ok(html.includes('/url-state.js'));
assert.ok(html.includes('function escapeHtml(value)'));
assert.ok(html.includes('const requestJson = (url, options = {}) => AppRuntime.apiJson(url, options);'));
assert.ok(html.includes('const withTaskAction = (action, button, loadingText) => AppRuntime.withApiAction(action, { button, loadingText });'));
assert.ok(html.includes("requestJson('/api/tasks/statuses')"));
assert.ok(html.includes('function applyTaskStatusOptions()'));
assert.ok(html.includes('function updateImportPreview()'));
assert.ok(html.includes('id="taskTableStatus" role="status" aria-live="polite"'));
assert.ok(html.includes('id="importInfo" role="status" aria-live="polite"'));
assert.ok(html.includes('id="syncInfo" role="status" aria-live="polite"'));
assert.ok(html.includes("if(el.taskTableStatus)el.taskTableStatus.textContent='Загрузка задач...'"));
assert.ok(html.includes('function isAllowedImportFile(file)'));
assert.ok(html.includes('Preview: найдено строк'));
assert.ok(html.includes('window.el = el'));
assert.ok(html.includes('el.table.addEventListener(\'click\''));
assert.ok(html.includes("event.target.closest('[data-edit-id]')"));
assert.ok(html.includes("event.target.closest('[data-delete-id]')"));
assert.ok(html.includes("el.importTasksBtn.addEventListener('click', ()=>withTaskAction"));
assert.ok(html.includes("el.csvFile.addEventListener('change',()=>updateImportPreview())"));
assert.ok(html.includes("el.importTasksBtn, 'Загрузка...'"));
assert.ok(html.includes("withTaskAction(async()=>{if(!el.newCategory.value.trim())return;"));
assert.ok(html.includes("withTaskAction(async()=>{const payload="));
assert.ok(html.includes('role="dialog"') || html.includes('task-modal-overlay'));
assert.ok(html.includes("event.key==='Escape'"));
assert.ok(!html.includes('onclick='));
assert.ok(!html.includes('fetch('));
assert.ok(!html.includes('document.querySelectorAll(\'[data-edit-id]\')'));
assert.ok(!html.includes('document.querySelectorAll(\'[data-delete-id]\')'));

console.log('tasksFrontend.smoke.test.js passed');
