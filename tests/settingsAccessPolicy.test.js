const assert = require('assert');
const fs = require('fs');

const server = fs.readFileSync('server.js', 'utf8');
const settingsHtml = fs.readFileSync('public/settings.html', 'utf8');
const settingsJs = fs.readFileSync('public/settings.js', 'utf8');
const mobileMenu = fs.readFileSync('public/shared-mobile-menu.js', 'utf8');
const desktopMenu = fs.readFileSync('public/shared-menu.js', 'utf8');

assert.ok(server.includes("app.get('/settings', (req, res) => {"), 'settings page should be available for authenticated users route');
assert.ok(!server.includes("app.get('/settings', requireAdminPage"), 'settings route must not be admin-guarded at page level');

assert.ok(settingsHtml.includes('<h2>Сменить мой пароль</h2>'));
assert.ok(!settingsHtml.includes('<h2>Сменить мой пароль</h2>\n          <form class="settings-grid app-mobile-filter-grid" id="changePasswordForm">\n            <div class="settings-field"><label>Текущий пароль</label><input id="currentPassword" type="password" required autocomplete="current-password"></div>\n            <div class="settings-field"><label>Новый пароль</label><input id="myNewPassword" type="password" required autocomplete="new-password"></div>\n            <button class="settings-btn app-mobile-action" type="submit">Сменить пароль</button>\n          </form>\n        </section>\n\n        <section class="settings-card app-mobile-card" data-admin-only>') || settingsHtml.includes('<section class="settings-card app-mobile-card">'));
assert.ok(settingsHtml.includes('data-admin-only'));

assert.ok(settingsJs.includes("const me = await apiJson('/api/me').catch(() => ({ user: null }));"));
assert.ok(settingsJs.includes("document.querySelectorAll('[data-admin-only]')"));
assert.ok(settingsJs.includes("if (!isAdmin)"));
assert.ok(settingsJs.includes('Доступны только личные настройки'));

assert.ok(mobileMenu.includes("{ page: 'settings', label: 'Настройки', path: '/settings'"));
assert.ok(desktopMenu.includes("id=\"navSettingsDesktop\""));

console.log('settingsAccessPolicy.test.js passed');
