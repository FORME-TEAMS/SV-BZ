const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { buildOperationsHeatmap, listOperationsFiles } = require('../services/heatmapService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heatmap-test-'));
const operations = path.join(dir, 'operations_export_2026_05_10.csv');
const vendings = path.join(dir, 'vendings.csv');

fs.writeFileSync(operations, 'дата;фио;c;d;e;f;номер аппарата;город\n2026-05-10 10:00;Иванов;;;;;1001;Москва\n2026-05-10 10:00;Иванов;;;;;1001;Москва\n2026-05-11 09:00;Петров;;;;;1001;Санкт-Петербург\n2026-05-12 08:00;Сидоров;;;;;1002;Москва\n2026-05-12 09:00;Без координат;;;;;9999;Москва\n');
const vendRow = new Array(22).fill('');
vendRow[2] = '1001'; vendRow[20] = '55.75'; vendRow[21] = '37.61';
const vendRow2 = new Array(22).fill('');
vendRow2[2] = '1002'; vendRow2[20] = '55.76'; vendRow2[21] = '37.62';
fs.writeFileSync(vendings, `${vendRow.join(';')}\n${vendRow2.join(';')}\n`);

const polygonsDir = path.join(dir, 'polygons');
fs.mkdirSync(polygonsDir, { recursive: true });
fs.writeFileSync(path.join(polygonsDir, 'zone.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37.60,55.74],[37.60,55.755],[37.615,55.755],[37.615,55.74],[37.60,55.74]]] }, properties: {} }]
}));
fs.writeFileSync(path.join(polygonsDir, 'zone-swapped.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[55.74,37.60],[55.755,37.60],[55.755,37.615],[55.74,37.615],[55.74,37.60]]] }, properties: {} }]
}));

const files = listOperationsFiles(dir);
assert.strictEqual(files.length, 1);
const data = buildOperationsHeatmap('', { dataDir: dir });
assert.strictEqual(data.totalOperations, 5);
assert.strictEqual(data.totalAvailableOperations, 4);
assert.strictEqual(data.visibleOperations, 4);
assert.strictEqual(data.matchedPoints, 2);
assert.strictEqual(data.totalAvailablePoints, 2);
assert.deepStrictEqual(data.availableCities, ['Москва', 'Санкт-Петербург']);
const allCityData = buildOperationsHeatmap('', { dataDir: dir });
assert.strictEqual(allCityData.totalOperations, 5);
assert.strictEqual(allCityData.points.find((p) => p.displayNumber === '1001').count, 3);
assert.strictEqual(allCityData.points.find((p) => p.displayNumber === '1002').count, 1);
assert.deepStrictEqual(allCityData.cityScope, []);
assert.strictEqual(allCityData.cityStats.filteredByCity, 0);
assert.strictEqual(allCityData.cityStats.unknownCity, 0);
const point1001 = data.points.find((p) => p.displayNumber === '1001');
assert.ok(point1001 && point1001.count === 3);
assert.ok(point1001.details.some((d) => d.fio === 'Иванов' && d.date === '2026-05-10 10:00' && d.count === 2));
assert.ok(point1001.details.some((d) => d.fio === 'Петров' && d.date === '2026-05-11 09:00' && d.count === 1));
const polygonData = buildOperationsHeatmap('', { dataDir: dir, polygonsDir, polygon: 'zone.geojson' });
assert.strictEqual(polygonData.matchedPoints, 1);
assert.strictEqual(polygonData.totalAvailableOperations, 4);
assert.strictEqual(polygonData.visibleOperations, 3);
assert.strictEqual(polygonData.totalAvailablePoints, 2);
assert.ok(polygonData.selectedPolygonGeometry);
assert.strictEqual(polygonData.points[0].displayNumber, '1001');
const swappedPolygonData = buildOperationsHeatmap('', { dataDir: dir, polygonsDir, polygon: 'zone-swapped.geojson' });
assert.strictEqual(swappedPolygonData.matchedPoints, 1);
assert.strictEqual(swappedPolygonData.points[0].displayNumber, '1001');
console.log('heatmapService tests passed');
