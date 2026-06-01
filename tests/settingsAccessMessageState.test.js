const assert = require('assert');
const fs = require('fs');

const js = fs.readFileSync('public/settings.js', 'utf8');

assert.ok(js.includes("setAccessMessage('Доступны только личные настройки (смена пароля). Для управления пользователями нужен администратор.', 'ok');"));
assert.ok(js.includes("setAccessMessage('');"));
assert.ok(js.includes("const me = await apiJson('/api/me').catch(() => ({ user: null }));"));
assert.ok(js.includes("const role = me?.user?.role || '';"));

console.log('settingsAccessMessageState.test.js passed');
