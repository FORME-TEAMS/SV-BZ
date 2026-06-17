const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-form-legacy-city-'));
const submissionsPath = path.join(tmpDir, 'report_form_submissions.json');
fs.writeFileSync(submissionsPath, JSON.stringify([
  { id: 1, city: '', fio: 'Legacy Blank' },
  { id: 2, city: 'мск', fio: 'Alias User' },
  { id: 3, city: 'Санкт-Петербург', fio: 'Valid User' },
  { id: 4, city: 'Неизвестный', fio: 'Manual User' },
], null, 2));

function run(args) {
  return spawnSync(process.execPath, ['scripts/report-form-legacy-city-audit.js', ...args], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, REPORT_FORM_SUBMISSIONS_PATH: submissionsPath },
    encoding: 'utf8',
  });
}

let result = run(['--json']);
assert.strictEqual(result.status, 0, result.stderr);
let report = JSON.parse(result.stdout);
assert.strictEqual(report.mode, 'dry-run');
assert.strictEqual(report.totalRows, 4);
assert.strictEqual(report.assignedDefaultCity, 1);
assert.strictEqual(report.normalizedAliases, 1);
assert.strictEqual(report.manualReviewRequired, 1);
assert.deepStrictEqual(report.reasons, { missing_city: 1, city_alias: 1, unknown_city: 1, valid_city: 1 });
assert.deepStrictEqual(report.manualReviewRows, [{ id: 4, city: 'Неизвестный', fio: 'Manual User' }]);
let rows = JSON.parse(fs.readFileSync(submissionsPath, 'utf8'));
assert.strictEqual(rows[0].city, '');
assert.strictEqual(rows[1].city, 'мск');

result = run(['--apply', '--json']);
assert.strictEqual(result.status, 0, result.stderr);
report = JSON.parse(result.stdout);
assert.strictEqual(report.mode, 'apply');
rows = JSON.parse(fs.readFileSync(submissionsPath, 'utf8'));
assert.strictEqual(rows[0].city, 'Москва');
assert.strictEqual(rows[1].city, 'Москва');
assert.strictEqual(rows[2].city, 'Санкт-Петербург');
assert.strictEqual(rows[3].city, 'Неизвестный');

console.log('reportFormLegacyCityAudit.test.js passed');
