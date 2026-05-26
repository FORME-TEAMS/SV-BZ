const assert = require('assert');
const { buildAvailabilityMapFromBuffer, roundSla } = require('../services/availabilityMapService');

const csv = Buffer.from([
  'LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Адрес;Город',
  '55.75;37.61;48;10;Точка 1;Москва',
  '55.76;37.62;24;0;Точка 2;Москва',
  '55.77;37.63;12;1;Точка 3;Москва',
  '55.78;37.64;10;1;Точка 4;Москва',
  '59.93;30.31;8;2;Точка 5;Санкт-Петербург',
].join('\n'));

const data = buildAvailabilityMapFromBuffer(csv, { allowedCities: ['Москва'] });
assert.strictEqual(data.success, true);
assert.strictEqual(data.parsedPoints, 4);
assert.strictEqual(data.cityStats.filteredByCity, 1);
assert.deepStrictEqual(data.points.map((point) => point.status), ['blue', 'green', 'yellow', 'red']);
assert.strictEqual(data.points[0].occupiedCells, 38);
assert.strictEqual(data.points[0].actualSla, 79.17);
assert.strictEqual(data.points[0].roundedSla, 80);
assert.strictEqual(data.points[1].roundedSla, 85);
assert.strictEqual(roundSla(83.33), 80);
assert.strictEqual(roundSla(66.66), 65);
assert.strictEqual(data.stats.blue, 1);
assert.strictEqual(data.stats.green, 1);
assert.strictEqual(data.stats.yellow, 1);
assert.strictEqual(data.stats.red, 1);

const noCity = buildAvailabilityMapFromBuffer(Buffer.from('LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount\n55.7;37.6;6;2'), { allowedCities: ['Москва'] });
assert.strictEqual(noCity.success, true);
assert.strictEqual(noCity.parsedPoints, 1);
assert.strictEqual(noCity.points[0].status, 'blue');

console.log('availabilityMapService.test.js passed');

const debugData = buildAvailabilityMapFromBuffer(Buffer.from('LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Город\n1;1;48;10;\n200;30;48;10;Москва'), { allowedCities: ['Москва'], debug: 'true' });
assert.strictEqual(debugData.debug.skippedReasonStats.unknown_city, 1);
assert.strictEqual(debugData.debug.skippedReasonStats.invalid_row, 1);
assert.strictEqual(debugData.success, true);
assert.strictEqual(debugData.parsedPoints, 0);
