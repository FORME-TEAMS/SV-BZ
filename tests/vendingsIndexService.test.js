const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getVendingsIndex, rebuildVendingsIndex, vendingsIndexDiagnostics } = require('../services/vendingsIndexService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendings-index-'));
const disconnections = JSON.stringify([{ disconnection_time: '2026-06-18T00:00:00.000Z' }]).replace(/"/g, '""');
fs.writeFileSync(path.join(dir, 'vendings.csv'), [
  'DisplayNumber,PlaceName,Address,City,Status,LocationLatitude,LocationLongitude,CellsTotal,FreeCellsCount,VendingType,Hidden,LocationOpenTime,LocationCloseTime,Disconnections',
  `1001,Точка 1,Адрес 1,Москва,ok,55.75,37.61,10,0,coffee,false,09:00,22:00,`,
  `1002,@Скрытая,Адрес 2,Санкт-Петербург,not_responding,55.76,37.62,10,10,snack,true,10:00,18:00,"${disconnections}"`
].join('\n'));

const now = new Date('2026-06-20T12:00:00.000Z');
const index = getVendingsIndex(dir, { now });
assert.strictEqual(index.metadata.sourceFile, 'vendings.csv');
assert.strictEqual(index.metadata.rows, 2);
assert.strictEqual(index.metadata.indexedRows, 2);
assert.ok(index.metadata.size > 0);
assert.ok(index.metadata.indexedAt);
assert.ok(Number.isFinite(index.metadata.durationMs));
assert.strictEqual(index.byDisplayNumber.get('1001').isFull, true);
assert.strictEqual(index.byDisplayNumber.get('1001').city, 'Москва');
assert.strictEqual(index.byDisplayNumber.get('1002').status, 'not_responding');
assert.strictEqual(index.byDisplayNumber.get('1002').locationOpenTime, '10:00');
assert.strictEqual(index.byDisplayNumber.get('1002').locationCloseTime, '18:00');
assert.strictEqual(index.byDisplayNumber.get('1002').isHiddenInVendings, true);
assert.strictEqual(index.byDisplayNumber.get('1002').isOfflineOver24h, true);

const cached = getVendingsIndex(dir, { now });
assert.strictEqual(cached, index);
const rebuilt = rebuildVendingsIndex(dir, { now });
assert.notStrictEqual(rebuilt, index);
assert.strictEqual(rebuilt.metadata.rows, 2);

const diagnostics = vendingsIndexDiagnostics(dir);
assert.strictEqual(diagnostics.source.found, true);
assert.strictEqual(diagnostics.index.sourceFile, 'vendings.csv');
assert.strictEqual(diagnostics.index.rows, 2);

const secondDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendings-index-second-'));
fs.copyFileSync(path.join(dir, 'vendings.csv'), path.join(secondDir, 'vendings.csv'));
getVendingsIndex(secondDir, { now });
assert.strictEqual(getVendingsIndex(dir, { now }), rebuilt, 'indexes for several city directories should remain cached');
fs.rmSync(secondDir, { recursive: true, force: true });

console.log('vendingsIndexService.test.js passed');
