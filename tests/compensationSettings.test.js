const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  DEFAULT_ADJUSTMENT_REASONS,
  normalizeAdjustmentReasons,
  readCompensationSettings,
  saveCompensationSettings,
  settingsPath,
} = require('../services/compensationSettings');

assert.deepStrictEqual(normalizeAdjustmentReasons([' Перерасчёт ', 'перерасчёт', '', 'Списание  суммы']), ['Перерасчёт', 'Списание суммы']);
assert.deepStrictEqual(normalizeAdjustmentReasons([]), DEFAULT_ADJUSTMENT_REASONS);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'comp-settings-'));
assert.deepStrictEqual(readCompensationSettings(tmp).adjustmentReasons, DEFAULT_ADJUSTMENT_REASONS);
const saved = saveCompensationSettings(tmp, { adjustmentReasons: ['Доначисление', 'Списание'] });
assert.deepStrictEqual(saved.adjustmentReasons, ['Доначисление', 'Списание']);
assert.ok(fs.existsSync(settingsPath(tmp)));
assert.deepStrictEqual(readCompensationSettings(tmp).adjustmentReasons, ['Доначисление', 'Списание']);

console.log('compensationSettings.test.js passed');
