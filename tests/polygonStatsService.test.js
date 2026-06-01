const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { buildPolygonStats, parseVendingsForPolygonStats } = require('../services/polygonStatsService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-'));
const polygonsDir = path.join(dir, 'polygons');
fs.mkdirSync(polygonsDir, { recursive: true });
fs.writeFileSync(path.join(polygonsDir, 'center.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[37.60, 55.70], [37.60, 55.80], [37.70, 55.80], [37.70, 55.70], [37.60, 55.70]]] } }]
}));
fs.writeFileSync(path.join(dir, 'vendings.csv'), [
  'DisplayNumber;PlaceName;Address;Name;VendingType;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent',
  '1001;Точка пустая;Москва, адрес 1;Название 1;relink;10;5;ok;55.75;37.61;0',
  '1002;Точка полная;Москва, адрес 2;Название 2;relink;10;5;ok;55.76;37.62;100',
  '1003;Точка частичная;Москва, адрес 3;Название 3;relink;10;5;not_responding;55.77;37.63',
  'ldx-77;Тех аппарат;Москва, адрес 4;Название 4;relink;10;5;ok;55.75;37.61',
  'LDX(123);Тех аппарат 2;Москва, адрес 4а;Название 4а;relink;10;5;ok;55.75;37.61',
  'nas_rus_88;NAS аппарат;Москва, адрес 5;Название 5;relink;10;5;ok;55.75;37.61',
  'NAS RUS 99;NAS аппарат 2;Москва, адрес 5а;Название 5а;relink;10;5;ok;55.75;37.61',
  '1006;LDX Локация;Москва, адрес 5б;Название 5б;relink;10;5;ok;55.75;37.61',
  '1007;Тип ldx;Москва, адрес 5в;Название 5в;ldx;10;5;ok;55.75;37.61;0',
  '1008;Тип nas_rus;Москва, адрес 5г;Название 5г;nas_rus;10;5;ok;55.75;37.61;100',
  '1004;@склад;Москва, адрес 6;Название 6;relink;10;5;ok;55.75;37.61',
  '1005;Вне полигона;Москва, адрес 7;Название 7;relink;10;5;ok;56.10;38.10'
].join('\n'));

const rows = parseVendingsForPolygonStats(path.join(dir, 'vendings.csv'));
assert.strictEqual(rows.length, 12);
assert.strictEqual(rows[0].displayNumber, '1001');
assert.strictEqual(rows[0].address, 'Москва, адрес 1');
assert.strictEqual(rows[0].name, 'Название 1');
assert.strictEqual(rows[0].vendingType, 'relink');
assert.strictEqual(rows[0].dustPercent, 0);
assert.strictEqual(rows[0].isEmpty, true);
assert.strictEqual(rows[1].dustPercent, 100);
assert.strictEqual(rows[1].isFull, true);

const data = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center.geojson' });
assert.strictEqual(data.vendingsFile, 'vendings.csv');
assert.strictEqual(data.selectedPolygon, 'center.geojson');
assert.strictEqual(data.stats.total, 2);
assert.strictEqual(data.stats.online, 2);
assert.strictEqual(data.stats.notResponding, 1);
assert.strictEqual(data.stats.availabilityTotal, 3);
assert.strictEqual(data.stats.availabilityPercent, 66.67);
assert.strictEqual(data.stats.empty, 1);
assert.strictEqual(data.stats.emptyPercent, 50);
assert.strictEqual(data.stats.full, 1);
assert.strictEqual(data.stats.fullPercent, 50);
assert.deepStrictEqual(data.stats.excluded, { vendingType: 2, machinePrefix: 5, notResponding: 1, hiddenLocation: 1, invalidCoordinates: 0, outsidePolygon: 1 });
assert.ok(data.machines.every((item) => !/^ldx/i.test(String(item.displayNumber))));
assert.ok(data.machines.every((item) => !/^nas[\s_-]?rus/i.test(String(item.displayNumber))));
assert.ok(data.machines.every((item) => !/^ldx/i.test(String(item.placeName))));
assert.ok(data.machines.every((item) => !/^(ldx|nas_rus)$/i.test(String(item.vendingType))));
assert.ok(data.machines.every((item) => item.status !== 'not_responding'));
assert.ok(data.machines.every((item) => !String(item.placeName).startsWith('@')));

const largeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-large-'));
const largePolygonsDir = path.join(largeDir, 'polygons');
fs.mkdirSync(largePolygonsDir, { recursive: true });
fs.writeFileSync(path.join(largePolygonsDir, 'all.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[37.60, 55.70], [37.60, 55.80], [37.70, 55.80], [37.70, 55.70], [37.60, 55.70]]] } }]
}));
const largeRows = ['DisplayNumber;PlaceName;Address;Name;VendingType;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent'];
for (let i = 0; i < 505; i += 1) {
  largeRows.push(`${90000 + i};Точка ${i};Адрес ${i};Название ${i};relink;10;5;ok;55.75;37.61;50`);
}
fs.writeFileSync(path.join(largeDir, 'vendings.csv'), largeRows.join('\n'));
const allPolygonsData = buildPolygonStats({ dataDir: largeDir, polygonsDir: largePolygonsDir, polygon: 'all.geojson' });
assert.strictEqual(allPolygonsData.stats.total, 505);
assert.strictEqual(allPolygonsData.machines.length, 505);
assert.strictEqual(allPolygonsData.listLimit.applied, false);
assert.strictEqual(allPolygonsData.listLimit.returned, 505);
const noPolygonData = buildPolygonStats({ dataDir: largeDir, polygonsDir: largePolygonsDir });
assert.strictEqual(noPolygonData.stats.total, 505);
assert.strictEqual(noPolygonData.machines.length, 500);
assert.strictEqual(noPolygonData.listLimit.applied, true);
assert.strictEqual(noPolygonData.listLimit.returned, 500);

console.log('polygonStatsService.test.js passed');
