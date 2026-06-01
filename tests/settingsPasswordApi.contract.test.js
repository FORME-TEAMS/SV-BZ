const assert = require('assert');
const fs = require('fs');

const server = fs.readFileSync('server.js', 'utf8');
const uiUtils = fs.readFileSync('public/ui-utils.js', 'utf8');
const settingsJs = fs.readFileSync('public/settings.js', 'utf8');

assert.ok(server.includes("app.put('/api/me/password'"));
assert.ok(server.includes("if (!req.authUser) return res.status(401).json({ error: 'Требуется авторизация' });"));
assert.ok(server.includes('await changeOwnPassword(req.authUser.id, req.body?.currentPassword, req.body?.newPassword);'));
assert.ok(server.includes("return res.json({ success: true, requireLogin: true });"));
assert.ok(server.includes("return res.status(400).json({ error: error.message });"));

assert.ok(settingsJs.includes("apiJson('/api/me/password'"));
assert.ok(settingsJs.includes("loadingText: 'Меняем...'"));
assert.ok(settingsJs.includes("setMessage('Пароль изменен', 'ok');"));

assert.ok(uiUtils.includes('status === 401'));
assert.ok(uiUtils.includes('Требуется вход'));

console.log('settingsPasswordApi.contract.test.js passed');
