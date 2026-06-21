const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/supervisor-schedule.html', 'utf8');
const js = fs.readFileSync('public/supervisor-schedule.js', 'utf8');
const menu = fs.readFileSync('public/shared-menu.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');

assert.ok(html.includes('График супервайзеров'));
assert.ok(html.includes('id="svGenerate"'));
assert.ok(html.includes('id="svExport"'));
assert.ok(html.includes('id="svAdd"'));
assert.ok(html.includes('data-sv-off-day'));
assert.ok(html.includes('Регулярные выходные СВ'));
assert.ok(html.includes('id="svCancelEdit"'));
assert.ok(js.includes('supervisorScheduleModule.v1'));
assert.ok(js.includes('statusLabels'));
assert.ok(js.includes('Дежурство'));
assert.ok(js.includes('normalizeOffDays'));
assert.ok(js.includes('applyWeeklyOffDaysToSchedule'));
assert.ok(js.includes('MAX_SUPPORT_PER_DAY = 2'));
assert.ok(js.includes('function previousSundaySupportIds'));
assert.ok(js.includes('function assignSupportDays'));
assert.ok(js.includes('strictCandidates'));
assert.ok(js.includes('ПН по возможности не назначается'));
assert.ok(html.includes('не более 2 дежурных в день'));
assert.ok(html.includes('прошлое ВС'));
assert.ok(js.includes('function editSupervisor'));
assert.ok(js.includes('регулярные и ручные выходные СВ не тронуты'));
assert.ok(js.includes('function generate()'));
assert.ok(js.includes('function exportCsv()'));
assert.ok(menu.includes('/supervisor-schedule'));
assert.ok(menu.includes('График СВ'));
assert.ok(server.includes("app.get('/supervisor-schedule'"));

console.log('supervisorScheduleFrontend.smoke.test.js passed');
