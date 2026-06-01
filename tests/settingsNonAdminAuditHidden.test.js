const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/settings.html', 'utf8');

assert.ok(html.includes('<h2>Аудит действий</h2>'));
assert.ok(html.includes('<section class="settings-card app-mobile-card" data-admin-only>\n          <h2>Аудит действий</h2>') || html.includes('<section class="settings-card app-mobile-card" data-admin-only\r\n          ><h2>Аудит действий</h2>'));

console.log('settingsNonAdminAuditHidden.test.js passed');
