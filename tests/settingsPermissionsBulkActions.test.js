const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/settings.html', 'utf8');
const js = fs.readFileSync('public/settings.js', 'utf8');

assert.ok(html.includes('.permissions-bulk-actions'));
assert.ok(js.includes('function permissionBulkActions()'));
assert.ok(js.includes('data-permissions-all'));
assert.ok(js.includes('data-permissions-none'));
assert.ok(js.includes("const allBtn = event.target.closest('[data-permissions-all]');"));
assert.ok(js.includes("const noneBtn = event.target.closest('[data-permissions-none]');"));
assert.ok(js.includes("row?.querySelectorAll('[data-permission]')?.forEach((input) => { input.checked = true; });"));
assert.ok(js.includes("row?.querySelectorAll('[data-permission]')?.forEach((input) => { input.checked = false; });"));

console.log('settingsPermissionsBulkActions.test.js passed');
