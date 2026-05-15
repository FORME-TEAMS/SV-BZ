const assert = require('assert');
const { parseOperationsFileMeta } = require('../services/heatmapService');
const meta = parseOperationsFileMeta('operations_export_2026_05_10T01_42_29.csv');
assert.strictEqual(meta.displayDate, '10.05.2026 01:42');
console.log('heatmap meta tests passed');

const invalid = parseOperationsFileMeta('other.csv');
assert.strictEqual(invalid.displayDate, 'other.csv');
