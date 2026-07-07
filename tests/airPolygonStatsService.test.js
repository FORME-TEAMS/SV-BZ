const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dbPath = require.resolve('../services/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: () => null } };
const { buildAirPolygonStats, stationStats } = require('../services/airPolygonStatsService');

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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'air-polygon-stats-'));
try {
  write(path.join(tmp, 'air', 'AIR.geojson'), JSON.stringify({
    type: 'Feature',
    properties: { name: 'AIR' },
    geometry: { type: 'Polygon', coordinates: [[[37,55],[38,55],[38,56],[37,56],[37,55]]] },
  }));
  write(path.join(tmp, 'vendings.csv'), [
    'DisplayNumber;PlaceName;Address;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections',
    '1001;Внутри 1;Адрес;10;2;ok;55.5;37.5;0;',
    '1002;Внутри 2;Адрес;6;4;not_responding;55.6;37.6;0;',
    '1003;Снаружи;Адрес;8;1;ok;59.0;40.0;0;',
  ].join('\n'));
  const result = buildAirPolygonStats({ dataDir: tmp, city: 'Москва' });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.polygonsDir, path.join(tmp, 'air'));
  assert.strictEqual(result.stats.length, 1);
  assert.strictEqual(result.stats[0].polygon, 'AIR.geojson');
  assert.strictEqual(result.stats[0].totalStations, 2);
  assert.strictEqual(result.stats[0].filledCells, 10);
  assert.strictEqual(result.stats[0].emptyCells, 6);
  assert.strictEqual(result.stats[0].availabilityPercent, 50);
  assert.strictEqual(result.stats[0].averageFillPercent, 62.5);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('airPolygonStatsService.test.js passed');
