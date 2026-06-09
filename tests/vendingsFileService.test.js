const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isVendingsCsvName, listVendingsCsvFiles, listVendingsFileNames, pickLatestVendingsFile } = require('../services/vendingsFileService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vendings-files-'));

fs.writeFileSync(path.join(dir, 'vendings.csv'), 'old');
fs.writeFileSync(path.join(dir, 'vendings (1).csv'), 'middle');
fs.writeFileSync(path.join(dir, 'vendings (2).csv'), 'new');
fs.writeFileSync(path.join(dir, 'vendings_2026_06_01T15_00_00.csv'), 'dated');
fs.writeFileSync(path.join(dir, 'vendings_map_export_ru.csv'), 'map');

const oldDate = new Date('2026-06-01T10:00:00Z');
const middleDate = new Date('2026-06-02T10:00:00Z');
const newDate = new Date('2026-06-03T10:00:00Z');
const datedDate = new Date('2026-05-31T10:00:00Z');
fs.utimesSync(path.join(dir, 'vendings.csv'), oldDate, oldDate);
fs.utimesSync(path.join(dir, 'vendings (1).csv'), middleDate, middleDate);
fs.utimesSync(path.join(dir, 'vendings (2).csv'), newDate, newDate);
fs.utimesSync(path.join(dir, 'vendings_2026_06_01T15_00_00.csv'), datedDate, datedDate);
fs.utimesSync(path.join(dir, 'vendings_map_export_ru.csv'), new Date('2026-06-04T10:00:00Z'), new Date('2026-06-04T10:00:00Z'));

assert.ok(isVendingsCsvName('vendings.csv'));
assert.ok(isVendingsCsvName('vendings (1).csv'));
assert.ok(isVendingsCsvName('vendings (2).csv'));
assert.ok(isVendingsCsvName('vendings_2026_06_01T15_00_00.csv'));
assert.ok(!isVendingsCsvName('vendings_map_export_ru.csv'));

assert.deepStrictEqual(listVendingsFileNames(dir), [
  'vendings (2).csv',
  'vendings (1).csv',
  'vendings.csv',
  'vendings_2026_06_01T15_00_00.csv'
]);
assert.strictEqual(listVendingsCsvFiles(dir)[0].name, 'vendings (2).csv');
assert.strictEqual(pickLatestVendingsFile(dir).name, 'vendings (2).csv');

console.log('vendingsFileService.test.js passed');
