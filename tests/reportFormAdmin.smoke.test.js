const assert = require('assert');
const fs = require('fs');
const html = fs.readFileSync('public/report-form-admin.html', 'utf8');
assert.ok(html.includes('id="cfgError"'));
assert.ok(html.includes('id="retryCfg"'));
assert.ok(html.includes('/admin-url-state.js'));
console.log('reportFormAdmin.smoke.test.js passed');
