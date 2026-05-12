const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { buildOperationsHeatmap, listOperationsFiles } = require('../services/heatmapService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heatmap-test-'));
const operations = path.join(dir, 'operations_export_2026_05_10.csv');
const vendings = path.join(dir, 'vendings.csv');

fs.writeFileSync(operations, 'a;b;c;d;e;f;номер аппарата\n;;;;;;1001\n;;;;;;1001\n;;;;;;1002\n');
const vendRow = new Array(22).fill('');
vendRow[2] = '1001'; vendRow[20] = '55.75'; vendRow[21] = '37.61';
const vendRow2 = new Array(22).fill('');
vendRow2[2] = '1002'; vendRow2[20] = '55.76'; vendRow2[21] = '37.62';
fs.writeFileSync(vendings, `${vendRow.join(';')}\n${vendRow2.join(';')}\n`);

const files = listOperationsFiles(dir);
assert.strictEqual(files.length, 1);
const data = buildOperationsHeatmap('', { dataDir: dir });
assert.strictEqual(data.totalOperations, 3);
assert.strictEqual(data.matchedPoints, 2);
assert.ok(data.points.some((p) => p.displayNumber === '1001' && p.count === 2));
console.log('heatmapService tests passed');
