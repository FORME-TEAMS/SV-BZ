const assert = require('assert');
const fs = require('fs');

const doc = fs.readFileSync('docs/multicity-data-sources.md', 'utf8');
const polygonStats = fs.readFileSync('public/polygon-stats.html', 'utf8');
const dailyCheck = fs.readFileSync('public/daily-check.html', 'utf8');

assert.ok(doc.includes('/data/msk/'));
assert.ok(doc.includes('/data/spb/'));
assert.ok(doc.includes('vendings*.csv'));
assert.ok(doc.includes('vendings_map_export_ru.csv'));
assert.ok(doc.includes('operations_export_*.csv'));
assert.ok(doc.includes('polygons/*.geojson'));
assert.ok(doc.includes('Все города'));
assert.ok(doc.includes('единый root-файл `/data/vendings.csv`'));
assert.ok(doc.includes('services/vendingsIndexService.js'));
assert.ok(doc.includes('root vendings index'));
assert.ok(doc.includes('Расходники, красный список и компенсации'));
assert.ok(polygonStats.includes('Файлы:'));
assert.ok(polygonStats.includes('all-city пользователь'));
assert.ok(dailyCheck.includes('папки выбранного города'));
assert.ok(dailyCheck.includes('polygons/*.geojson'));

console.log('multicityDataSourcesDocs.test.js passed');
