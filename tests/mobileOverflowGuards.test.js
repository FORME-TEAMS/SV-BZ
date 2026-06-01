const assert = require('assert');
const fs = require('fs');

const schedule = fs.readFileSync('public/schedule.html', 'utf8');
const settings = fs.readFileSync('public/settings.html', 'utf8');

assert.ok(schedule.includes('.schedule-wrap{padding:12px;width:100%;max-width:100%;box-sizing:border-box;overflow-x:hidden}'));
assert.ok(schedule.includes('.schedule-mobile-days{grid-template-columns:1fr;overflow:visible}'));
assert.ok(schedule.includes('body[data-page="schedule"] .desktop-main{min-height:0;margin-left:0}'));

assert.ok(settings.includes('.desktop-main{margin-left:0}'));
assert.ok(settings.includes('.settings-table,.settings-table thead,.settings-table tbody,.settings-table tr,.settings-table td{display:block;width:100%}'));

console.log('mobileOverflowGuards.test.js passed');
