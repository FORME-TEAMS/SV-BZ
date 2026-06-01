const assert = require('assert');
const fs = require('fs');

const pages = {
  tasks: fs.readFileSync('public/tasks.html', 'utf8'),
  settings: fs.readFileSync('public/settings.html', 'utf8'),
  nrp: fs.readFileSync('public/nrp.html', 'utf8'),
  salary: fs.readFileSync('public/salary.html', 'utf8'),
  compensations: fs.readFileSync('public/compensations.html', 'utf8'),
  consumables: fs.readFileSync('public/consumables.html', 'utf8'),
  redList: fs.readFileSync('public/red-list.html', 'utf8'),
  reportForm: fs.readFileSync('public/report-form.html', 'utf8'),
  reportFormAdmin: fs.readFileSync('public/report-form-admin.html', 'utf8')
};

const expectations = {
  tasks: ['task-action-panel app-mobile-actions app-mobile-filter-grid', 'task-import-grid app-mobile-filter-grid', 'task-toolbar task-toolbar-spaced app-mobile-actions', 'task-card app-mobile-card'],
  settings: ['settings-card app-mobile-card', 'settings-grid app-mobile-filter-grid', 'settings-btn app-mobile-action'],
  nrp: ['nrp-card app-mobile-card', 'nrp-actions app-mobile-actions', 'nrp-tabs app-mobile-chip-rail', 'nrp-tab-btn app-mobile-chip'],
  salary: ['upload-card app-mobile-card', 'settings-bar app-mobile-actions app-mobile-filter-grid', 'btn-calculate app-mobile-action', 'rate-info app-mobile-chip-rail'],
  compensations: ['comp-card app-mobile-card', 'comp-form app-mobile-filter-grid', 'btn-primary app-mobile-action', 'stat-salary-card app-mobile-card'],
  consumables: ['task-card app-mobile-card', 'task-filter app-mobile-filter-grid', 'task-toolbar app-toolbar-spaced app-mobile-actions', 'status-select app-mobile-select'],
  redList: ['red-card app-mobile-card', 'red-filter app-mobile-filter-grid', 'task-toolbar app-toolbar-spaced app-mobile-actions', 'indicator-select app-mobile-select'],
  reportForm: ['rf-card app-mobile-card', 'rf-grid app-mobile-filter-grid', 'rf-submit app-mobile-action', 'rf-select app-mobile-select', 'rf-input app-mobile-input'],
  reportFormAdmin: ['adm-card app-mobile-card', 'adm-filter app-mobile-filter-grid', 'adm-stats-controls app-mobile-filter-grid', 'adm-confirm-actions app-mobile-actions']
};

Object.entries(expectations).forEach(([page, tokens])=>{
  tokens.forEach((token)=>assert.ok(pages[page].includes(token), `${page} should include ${token}`));
});

assert.ok(pages.tasks.includes('id="importInfo" role="status" aria-live="polite"'));
assert.ok(pages.settings.includes('users-settings-table'));
assert.ok(pages.nrp.includes('id="uploadModalCard" role="dialog" aria-modal="true"'));
assert.ok(pages.salary.includes('Скачать шаблон зарплаты'));
assert.ok(pages.compensations.includes('id="compMessage"') || pages.compensations.includes('id="message"'));
assert.ok(pages.consumables.includes('data-status class="app-grid-full"') || pages.consumables.includes('data-status'));
assert.ok(pages.redList.includes('data-filter-indicator'));
assert.ok(pages.reportForm.includes('accept="image/*"'));
assert.ok(pages.reportFormAdmin.includes('id="pageInfo"'));

Object.entries(pages).forEach(([page, html])=>{
  assert.ok(!html.includes('onclick='), `${page} should not use inline onclick`);
});

console.log('mobilePagesPolish.test.js passed');
