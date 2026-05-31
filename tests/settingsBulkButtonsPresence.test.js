const assert = require('assert');
const fs = require('fs');

const js = fs.readFileSync('public/settings.js', 'utf8');

assert.ok(js.includes('data-permissions-all'));
assert.ok(js.includes('data-permissions-none'));
assert.ok(js.includes('Все права'));
assert.ok(js.includes('Снять всё'));

console.log('settingsBulkButtonsPresence.test.js passed');
