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
assert.ok(js.includes('supervisorScheduleModule.v1'));
assert.ok(js.includes('statusLabels'));
assert.ok(js.includes('Дежурство'));
assert.ok(js.includes('explicitOffDays'));
assert.ok(js.includes('указанные выходные СВ не тронуты'));
assert.ok(js.includes('function generate()'));
assert.ok(js.includes('function exportCsv()'));
assert.ok(menu.includes('/supervisor-schedule'));
assert.ok(menu.includes('График СВ'));
assert.ok(server.includes("app.get('/supervisor-schedule'"));

console.log('supervisorScheduleFrontend.smoke.test.js passed');
