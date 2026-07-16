const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/polygon-neon-map.html', 'utf8');
const js = fs.readFileSync('public/polygon-neon-map.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const accessRoutes = fs.readFileSync('config/accessRoutes.js', 'utf8');
const menu = fs.readFileSync('public/shared-menu.js', 'utf8') + fs.readFileSync('public/shared-mobile-menu.js', 'utf8');

assert.ok(html.includes('data-page="polygon-neon-map-hidden"'));
assert.ok(html.includes('Скрытый модуль'));
assert.ok(html.includes('polygonNeonMapNumber'));
assert.ok(html.includes('polygonNeonMapAdd'));
assert.ok(html.includes('polygonNeonMapClear'));
assert.ok(html.includes('polygonNeonMapColor'));
assert.ok(html.includes('polygonNeonMapList'));
assert.ok(html.includes('Цвет подсветки'));
assert.ok(html.includes('/polygon-neon-map.js'));
assert.ok(js.includes("STORAGE_KEY = 'polygonNeonMapNumbers'"));
assert.ok(js.includes('function normalizeColor'));
assert.ok(js.includes('function normalizeStoredItem'));
assert.ok(js.includes('function renderList'));
assert.ok(js.includes('data-delete-neon'));
assert.ok(js.includes('Подсветка удалена'));
assert.ok(!js.includes('/api/polygon-stats/public-map?'), 'separate neon module should only manage numbers/colors, not render the map');
assert.ok(css.includes('.polygon-neon-map-marker'));
assert.ok(css.includes('@keyframes polygon-neon-map-breath'));
assert.ok(css.includes('.polygon-stats-map-legend .is-neon-machine'));
assert.ok(css.includes('.polygon-neon-admin-row'));
assert.ok(css.includes('.polygon-neon-admin-swatch'));
assert.ok(server.includes("app.get('/polygon-neon-map'"));
assert.ok(accessRoutes.includes("'/polygon-neon-map'"));
assert.ok(accessRoutes.includes("'/polygon-neon-map.js'"));
assert.ok(!menu.includes('/polygon-neon-map'), 'hidden neon map must not be added to desktop/mobile menus');

console.log('polygonNeonMapFrontend.smoke.test.js passed');
