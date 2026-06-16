const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { clearCsvFileCache, parseCsvFileCached } = require('../services/csvService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-file-cache-'));
const file = path.join(dir, 'vendings.csv');

clearCsvFileCache();
fs.writeFileSync(file, 'DisplayNumber;Status\n1001;ok\n');
const first = parseCsvFileCached(file, { headers: true });
const second = parseCsvFileCached(file, { headers: true });
assert.strictEqual(first, second, 'unchanged vendings file should be served from cache');
assert.strictEqual(second.rows[0].object.Status, 'ok');

fs.writeFileSync(file, 'DisplayNumber;Status\n1001;not_responding\n');
const changed = parseCsvFileCached(file, { headers: true });
assert.notStrictEqual(changed, first, 'changed vendings file should invalidate cache by size/mtime');
assert.strictEqual(changed.rows[0].object.Status, 'not_responding');

clearCsvFileCache();
console.log('csvFileCache.test.js passed');
