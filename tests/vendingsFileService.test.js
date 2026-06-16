const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describeVendingsSource, isVendingsCsvName, listVendingsCsvFiles, listVendingsFileNames, pickLatestVendingsFile, vendingsSequence } = require('../services/vendingsFileService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendings-files-'));

fs.writeFileSync(path.join(dir, 'vendings.csv'), 'old');
fs.writeFileSync(path.join(dir, 'vendings (1).csv'), 'middle');
fs.writeFileSync(path.join(dir, 'vendings (2).csv'), 'new');
fs.writeFileSync(path.join(dir, 'vendings (10).csv'), 'freshest');
fs.writeFileSync(path.join(dir, 'vendings_2026_06_01T15_00_00.csv'), 'dated');
fs.writeFileSync(path.join(dir, 'vendings_map_export_ru.csv'), 'map');

const oldDate = new Date('2026-06-01T10:00:00Z');
const middleDate = new Date('2026-06-02T10:00:00Z');
const newDate = new Date('2026-06-03T10:00:00Z');
const freshestDate = new Date('2026-05-30T10:00:00Z');
const datedDate = new Date('2026-06-05T10:00:00Z');
fs.utimesSync(path.join(dir, 'vendings.csv'), oldDate, oldDate);
fs.utimesSync(path.join(dir, 'vendings (1).csv'), middleDate, middleDate);
fs.utimesSync(path.join(dir, 'vendings (2).csv'), newDate, newDate);
fs.utimesSync(path.join(dir, 'vendings (10).csv'), freshestDate, freshestDate);
fs.utimesSync(path.join(dir, 'vendings_2026_06_01T15_00_00.csv'), datedDate, datedDate);
fs.utimesSync(path.join(dir, 'vendings_map_export_ru.csv'), new Date('2026-06-04T10:00:00Z'), new Date('2026-06-04T10:00:00Z'));

assert.ok(isVendingsCsvName('vendings.csv'));
assert.ok(isVendingsCsvName('vendings (1).csv'));
assert.ok(isVendingsCsvName('vendings (2).csv'));
assert.ok(isVendingsCsvName('vendings (10).csv'));
assert.ok(!isVendingsCsvName('vendings_2026_06_01T15_00_00.csv'));
assert.ok(!isVendingsCsvName('vendings_map_export_ru.csv'));

assert.deepStrictEqual(listVendingsFileNames(dir), [
  'vendings (10).csv',
  'vendings (2).csv',
  'vendings (1).csv',
  'vendings.csv'
]);
assert.strictEqual(vendingsSequence('vendings.csv'), 0);
assert.strictEqual(vendingsSequence('vendings (10).csv'), 10);
assert.strictEqual(listVendingsCsvFiles(dir)[0].name, 'vendings (10).csv');
assert.strictEqual(pickLatestVendingsFile(dir).name, 'vendings (10).csv');
const source = describeVendingsSource(dir);
assert.strictEqual(source.found, true);
assert.strictEqual(source.active.name, 'vendings (10).csv');
assert.strictEqual(source.active.isActive, true);
assert.deepStrictEqual(source.files.filter((file) => file.isActive).map((file) => file.name), ['vendings (10).csv']);
assert.match(source.naming, /самым свежим/);

console.log('vendingsFileService.test.js passed');
