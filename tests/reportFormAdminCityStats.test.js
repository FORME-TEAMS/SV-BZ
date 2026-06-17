const assert = require('assert');
const fs = require('fs');

const js = fs.readFileSync('public/report-form-admin.js', 'utf8');

assert.ok(js.includes('function renderCityStatsInfo'));
assert.ok(js.includes('visibleRowsByCity'));
assert.ok(js.includes('emptyFioCities'));
assert.ok(js.includes('unknownFioCities'));
assert.ok(js.includes('missingCityRows'));
assert.ok(js.includes('Неизвестные города ФИО'));
assert.ok(js.includes('Неизвестных городов ФИО нет'));
assert.ok(js.includes('Заявки без города'));
assert.ok(js.includes('Заявок без города нет'));
assert.ok(js.includes('adm-city-stat-warning'));
assert.ok(js.includes('adm-city-stat-ok'));

console.log('reportFormAdminCityStats.test.js passed');
