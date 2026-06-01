process.env.DB_ENABLED = 'false';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  collectDailyCheck,
  getDailyCheckConfig,
  getDailyCheckReport,
  parseTouchedMachines,
  saveDailyCheckConfig
} = require('../services/dailyCheckService');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-check-service-'));
  const polygonsDir = path.join(dir, 'poligons');
  fs.mkdirSync(polygonsDir, { recursive: true });
  fs.writeFileSync(path.join(polygonsDir, 'zone.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  fs.writeFileSync(path.join(polygonsDir, 'zone-2.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[38,56],[38,57],[39,57],[39,56],[38,56]]] }, properties: {} }));
  const oldVendingsPath = path.join(dir, 'vendings_map_export_ru_old.csv');
  fs.writeFileSync(oldVendingsPath, 'PlaceName;DisplayNumber;Status;CellsTotal;FreeCellsCount;LocationLatitude;LocationLongitude;Address\n1111;Старый;ok;48;12;55.5;37.5;Адрес old\n');
  fs.utimesSync(oldVendingsPath, new Date('2026-06-01T08:00:00Z'), new Date('2026-06-01T08:00:00Z'));
  fs.writeFileSync(path.join(dir, 'vendings_map_export_ru.csv'), 'PlaceName;DisplayNumber;Status;CellsTotal;FreeCellsCount;LocationLatitude;LocationLongitude;Address\nТочка 1;3001;ok;48;12;55.5;37.5;Адрес 1\nТочка 2;3002;ok;48;9;55.6;37.6;Адрес 2\nНе отвечает;3003;not_responding;48;12;55.7;37.7;Адрес 3\nТочка 3;5001;ok;24;4;56.5;38.5;Адрес 4\nДалеко;9999;ok;48;12;58;40;Адрес 5\n');
  const statePath = path.join(dir, 'daily-check-state.json');
  const configPath = path.join(dir, 'daily-check-config.json');
  saveDailyCheckConfig({ selectedPolygons: ['zone.geojson'], active: true }, configPath);
  assert.deepStrictEqual(getDailyCheckConfig(configPath).selectedPolygons, ['zone.geojson']);

  let result = await collectDailyCheck({ dataDir: dir, polygonsDir, statePath, configPath, now: new Date('2026-06-01T09:00:00Z') });
  assert.strictEqual(result.stats.selectedPolygons, 2);
  assert.strictEqual(result.stats.totalInPolygons, 2);
  assert.strictEqual(result.stats.pending, 2);
  assert.strictEqual(result.stats.withOperations, 0);
  assert.strictEqual(result.stats.outsidePolygons, 1);
  assert.deepStrictEqual(result.stats.byPolygon, [
    { polygon: 'zone-2.geojson', total: 1, pending: 1, withOperations: 0, added: 1, removedByOperations: 0 },
    { polygon: 'zone.geojson', total: 1, pending: 1, withOperations: 0, added: 1, removedByOperations: 0 }
  ]);
  assert.strictEqual(result.items.length, 2);
  assert.strictEqual(result.polygons.length, 2);
  assert.strictEqual(result.polygons[0].items[0].displayNumber, '5001');
  assert.strictEqual(result.polygons[1].items[0].displayNumber, '3001');
  assert.strictEqual(result.polygons[1].items[0].lat, 55.5);
  assert.strictEqual(result.polygons[1].items[0].lon, 37.5);
  assert.strictEqual(result.polygons[1].items[0].polygonSource, 'vendings_coordinates');
  assert.ok(result.items.every((item) => item.status !== 'not_responding'));
  assert.ok(result.items.every((item) => item.freeCells >= 4));
  assert.strictEqual(result.items[0].polygon, 'zone-2.geojson');

  const oldOpsPath = path.join(dir, 'operations_export_2026_06_01T08_00_00.csv');
  fs.writeFileSync(oldOpsPath, 'дата;фио;c;d;e;f;номер аппарата;город\n2026-06-01 08:00;Петров;;;;;3002;Москва\n');
  fs.utimesSync(oldOpsPath, new Date('2026-06-01T08:00:00Z'), new Date('2026-06-01T08:00:00Z'));
  fs.writeFileSync(path.join(dir, 'operations_export_2026_06_01T15_53_34.csv'), 'дата;фио;c;d;e;f;номер аппарата;город\n2026-06-01 15:53;Иванов;;;;;3001;Москва\n');
  const touched = parseTouchedMachines(path.join(dir, 'operations_export_2026_06_01T15_53_34.csv'));
  assert.ok(touched.has('3001'));
  result = await collectDailyCheck({ dataDir: dir, polygonsDir, statePath, configPath, now: new Date('2026-06-01T16:00:00Z') });
  assert.strictEqual(result.stats.totalInPolygons, 2);
  assert.strictEqual(result.stats.pending, 1);
  assert.strictEqual(result.stats.withOperations, 1);
  assert.strictEqual(result.stats.outsidePolygons, 1);
  assert.deepStrictEqual(result.stats.byPolygon, [
    { polygon: 'zone-2.geojson', total: 1, pending: 1, withOperations: 0, added: 0, removedByOperations: 0 },
    { polygon: 'zone.geojson', total: 1, pending: 0, withOperations: 1, added: 0, removedByOperations: 1 }
  ]);
  assert.strictEqual(result.items[0].displayNumber, '5001');
  assert.strictEqual(result.polygons[0].items.length, 1);
  assert.strictEqual(result.polygons[1].items.length, 0);
  assert.strictEqual(result.polygons[1].touched.length, 1);
  assert.strictEqual(result.touched.length, 1);

  const report = getDailyCheckReport({ statePath, now: new Date('2026-06-01T21:00:00Z') });
  assert.strictEqual(report.stats.pending, 1);
  assert.strictEqual(report.items[0].displayNumber, '5001');
  assert.strictEqual(report.polygons[0].items[0].displayNumber, '5001');
  console.log('dailyCheckService.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
