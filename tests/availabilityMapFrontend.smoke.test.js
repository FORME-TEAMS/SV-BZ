const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/availability-map.html', 'utf8');
const js = fs.readFileSync('public/availability-map.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const sharedMenu = fs.readFileSync('public/shared-menu.js', 'utf8');
const mobileMenu = fs.readFileSync('public/shared-mobile-menu.js', 'utf8');

assert.ok(html.includes('data-page="availability-map"'));
assert.ok(html.includes('id="availabilityFile"'));
assert.ok(html.includes('id="availabilityMap"'));
assert.ok(html.includes('/availability-map.js'));
assert.ok(html.includes('api-maps.yandex.ru'));
assert.ok(js.includes('/api/availability-map/preview'));
assert.ok(js.includes('new ymaps.Circle'));
assert.ok(js.includes('status === \'blue\''));
assert.ok(js.includes('Фактический SLA'));
assert.ok(js.includes('Округлённый SLA'));
assert.ok(css.includes('#availabilityMap'));
assert.ok(html.includes('48/10 → SLA 80'));
assert.ok(html.includes('id="availabilityPolygonSelect"'));
assert.ok(js.includes('/api/availability-map/polygons'));
assert.ok(js.includes("form.append('polygon', polygon)"));
assert.ok(js.includes('buildPolygonObjects(data.selectedPolygonGeometry)'));
assert.ok(js.includes('timeout: 120000'));
assert.ok(css.includes('.availability-criteria'));
assert.ok(sharedMenu.includes('/availability-map'));
assert.ok(mobileMenu.includes('/availability-map'));
assert.ok(!html.includes('onclick='));

console.log('availabilityMapFrontend.smoke.test.js passed');
