const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DB_ENABLED = 'false';

const { checkPath, buildHealthReport } = require('../services/healthService');

(async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'money-health-'));
  const missingPath = path.join(tmpRoot, 'missing');
  const missing = checkPath(missingPath);
  assert.strictEqual(missing.ok, false);
  assert.strictEqual(missing.exists, false);
  assert.strictEqual(fs.existsSync(missingPath), false, 'checkPath must not create missing paths');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(missing, 'path'), false, 'health payload must not expose absolute paths');

  const existingPath = path.join(tmpRoot, 'existing');
  fs.mkdirSync(existingPath);
  const existing = checkPath(existingPath);
  assert.strictEqual(existing.ok, true);
  assert.strictEqual(existing.exists, true);
  assert.strictEqual(existing.name, 'existing');

  const report = await buildHealthReport();
  assert.ok(['ok', 'degraded'].includes(report.status));
  assert.strictEqual(Object.prototype.hasOwnProperty.call(report.checks.env, 'triedPaths'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(report.checks.env, 'cwd'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(report.checks.filesystem.data, 'path'), false);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
})().then(() => {
  console.log('healthService.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
