const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/settings.html', 'utf8');

assert.ok(html.includes('.permissions-grid input{min-width:auto;width:18px;height:18px;accent-color:#e7c900;flex:0 0 auto}'));
assert.ok(html.includes('.permissions-bulk-actions{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}'));
assert.ok(html.includes('.permissions-bulk-actions{display:grid;grid-template-columns:1fr 1fr}'));

console.log('settingsPermissionsMobileStyle.test.js passed');
