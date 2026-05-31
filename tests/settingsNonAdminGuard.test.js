const assert = require('assert');
const fs = require('fs');

const js = fs.readFileSync('public/settings.js', 'utf8');
const html = fs.readFileSync('public/settings.html', 'utf8');

assert.ok(js.includes("const me = await apiJson('/api/me').catch(() => ({ user: null }));"));
assert.ok(js.includes("if (!isAdmin) {"));
assert.ok(js.includes("setAccessMessage('Доступны только личные настройки (смена пароля). Для управления пользователями нужен администратор.', 'ok');"));

const nonAdminBlock = js.split('if (!isAdmin) {')[1].split('}')[0];
assert.ok(nonAdminBlock.includes('return;'), 'non-admin branch should return before admin API loaders');
assert.ok(html.includes('id="settingsAccessMessage" role="status" aria-live="polite"'));

console.log('settingsNonAdminGuard.test.js passed');
