const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dbPath = require.resolve('../services/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: () => null } };
const { airPolygonSourceCity, buildAirPolygonStats, stationStats } = require('../services/airPolygonStatsService');

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const direct = stationStats([
  { status: 'ok', totalCells: 10, freeCells: 2 },
  { status: 'not_responding', totalCells: 6, freeCells: 4, offlineHours: 48 },
  { status: 'not_responding', totalCells: 8, freeCells: 2, offlineHours: 72 },
]);
assert.deepStrictEqual(direct, {
  totalStations: 3,
  averageFillPercent: 66.67,
  availabilityPercent: 33.33,
  filledCells: 16,
  emptyCells: 8,
  averageOfflineDays: 2.5,
  offlineStations: 2,
});

assert.strictEqual(airPolygonSourceCity('Внуково.geojson'), '76663cd1-710b-490f-aabc-997660fee3f7');
assert.strictEqual(airPolygonSourceCity('Домодедово.geojson'), '76663cd1-710b-490f-aabc-997660fee3f7');
assert.strictEqual(airPolygonSourceCity('Шереметьево.geojson'), '76663cd1-710b-490f-aabc-997660fee3f7');
assert.strictEqual(airPolygonSourceCity('Пулково.geojson'), '77058ee0-dccc-4341-96bd-0d2f13951df4');
assert.strictEqual(airPolygonSourceCity('Адлер.geojson'), 'd6292266-0163-443d-ba68-ae5250b15fe2');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'air-polygon-stats-'));
try {
  write(path.join(tmp, 'air', 'AIR.geojson'), JSON.stringify({
    type: 'Feature',
    properties: { name: 'AIR' },
    geometry: { type: 'Polygon', coordinates: [[[37,55],[38,55],[38,56],[37,56],[37,55]]] },
  }));
  write(path.join(tmp, 'air', 'Пулково.geojson'), JSON.stringify({
    type: 'Feature',
    properties: { name: 'Пулково' },
    geometry: { type: 'Polygon', coordinates: [[[30,59],[31,59],[31,60],[30,60],[30,59]]] },
  }));
  write(path.join(tmp, 'vending.csv'), [
    'id;display_number;franchisee_id;location_name;cells_total;FreeCellsCount;status;latitude;longitude;offline_hours',
    'cb0e1fc0-b05c-4c29-b1c1-626246619f47;1001;76663cd1-710b-490f-aabc-997660fee3f7;Внутри 1;10;2;ok;55.5;37.5;',
    'bc535d16-1144-4376-bf67-f6f9a51b4d47;1002;76663cd1-710b-490f-aabc-997660fee3f7;Внутри 2;6;4;not_responding;55.6;37.6;48',
    '19424ecf-71c1-4c93-a9ad-31bdcbd6cbb8;1003;76663cd1-710b-490f-aabc-997660fee3f7;Снаружи;8;1;ok;59;40;',
    'c946074c-7c4c-4cfb-9a5b-c4673a138b3e;2001;77058ee0-dccc-4341-96bd-0d2f13951df4;Пулково;8;1;ok;59.5;30.5;',
  ].join('\n'));
  const result = buildAirPolygonStats({ dataDir: tmp, city: '76663cd1-710b-490f-aabc-997660fee3f7' });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.polygonsDir, path.join(tmp, 'air'));
  assert.strictEqual(result.stats.length, 2);
  const air = result.stats.find((row) => row.polygon === 'AIR.geojson');
  const pulkovo = result.stats.find((row) => row.polygon === 'Пулково.geojson');
  assert.strictEqual(air.sourceCity, '76663cd1-710b-490f-aabc-997660fee3f7');
  assert.strictEqual(pulkovo.sourceCity, '77058ee0-dccc-4341-96bd-0d2f13951df4');
  assert.strictEqual(pulkovo.vendingsFile, 'vending.csv');
  assert.strictEqual(pulkovo.totalStations, 1);
  assert.strictEqual(air.totalStations, 2);
  assert.strictEqual(air.filledCells, 10);
  assert.strictEqual(air.emptyCells, 6);
  assert.strictEqual(air.availabilityPercent, 50);
  assert.strictEqual(air.averageFillPercent, 62.5);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('airPolygonStatsService.test.js passed');
