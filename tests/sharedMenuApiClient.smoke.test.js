const assert = require('assert');
const fs = require('fs');

const sharedMenu = fs.readFileSync('public/shared-menu.js', 'utf8');
const sharedMobileMenu = fs.readFileSync('public/shared-mobile-menu.js', 'utf8');
const style = fs.readFileSync('public/style.css', 'utf8');

assert.ok(sharedMenu.includes('window.apiClient.json(url, options)'));
assert.ok(sharedMenu.includes("apiJson('/api/me')"));
assert.ok(sharedMenu.includes("apiJson('/api/logout', { method: 'POST' })"));
assert.ok(sharedMobileMenu.includes('window.apiClient.json(url, options)'));
assert.ok(sharedMobileMenu.includes("apiJson('/api/me')"));
assert.ok(sharedMobileMenu.includes("apiJson('/api/logout', { method: 'POST' })"));
assert.ok(sharedMenu.includes('cityScopeLabel(user)'));
assert.ok(sharedMobileMenu.includes('cityScopeLabel(user)'));
assert.ok(!sharedMenu.includes('fetch('));
assert.ok(!sharedMobileMenu.includes('fetch('));
assert.ok(sharedMenu.includes('is-shared-desktop-menu'));
assert.ok(sharedMenu.includes('shared-desktop-nav-group'));
assert.ok(sharedMenu.includes('data-compact="${compact ?'));
assert.ok(sharedMenu.includes('data-nav-to'));
assert.ok(sharedMenu.includes('shared-desktop-bottom-nav'));
assert.ok(style.includes('width: 72px;'));
assert.ok(style.includes('width: 286px;'));
assert.ok(style.includes('margin-left: 72px;'));
assert.ok(style.includes('shared-desktop-bottom-nav'));
assert.ok(style.includes('Visual density and rail-centering pass'));
assert.ok(style.includes('body{font-size:14px;line-height:1.45;}'));
assert.ok(style.includes('.desktop-sidebar.is-shared-desktop-menu{align-items:center;padding-left:8px;padding-right:8px;}'));
assert.ok(style.includes(':not(:hover):not(:focus-within) .shared-desktop-nav-item'));
assert.ok(style.includes('Desktop menu rail alignment fix'));
assert.ok(style.includes('--desktop-rail-width:76px'));
assert.ok(style.includes('.shared-desktop-nav-label{display:none!important;}'));
assert.ok(style.includes('gap:0!important;justify-content:center!important;overflow:hidden;'));

const pages = [
  'public/tasks.html',
  'public/schedule.html',
  'public/red-list.html',
  'public/consumables.html',
  'public/report-form-admin.html',
  'public/engineers.html',
  'public/nrp.html',
  'public/compensations.html',
  'public/settings.html',
  'public/salary.html',
];

for (const page of pages) {
  const html = fs.readFileSync(page, 'utf8');
  if (!html.includes('/shared-menu.js')) continue;
  assert.ok(html.includes('/apiClient.js'), `${page} must load apiClient before shared menus`);
  assert.ok(html.indexOf('/apiClient.js') < html.indexOf('/shared-menu.js'), `${page} must load apiClient before shared-menu`);
  if (html.includes('/shared-mobile-menu.js')) {
    assert.ok(html.indexOf('/apiClient.js') < html.indexOf('/shared-mobile-menu.js'), `${page} must load apiClient before shared-mobile-menu`);
  }
}

console.log('sharedMenuApiClient.smoke.test.js passed');
