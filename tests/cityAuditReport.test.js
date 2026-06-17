const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'city-audit-report-'));
const configPath = path.join(tmpDir, 'report_form_config.json');
const submissionsPath = path.join(tmpDir, 'report_form_submissions.json');
const usersPath = path.join(tmpDir, 'auth_users.json');

fs.writeFileSync(configPath, JSON.stringify({ fioOptionsByCity: { 'Москва': ['Иван'], 'Неизвестный': ['Legacy'] } }, null, 2));
fs.writeFileSync(submissionsPath, JSON.stringify([
  { id: 1, city: '', fio: 'Missing City' },
  { id: 2, city: 'мск', fio: 'Alias City' },
  { id: 3, city: 'Город X', fio: 'Unknown City' },
], null, 2));
fs.writeFileSync(usersPath, JSON.stringify([
  { login: 'admin', role: 'admin' },
  { login: 'viewer-empty', role: 'viewer', cityScope: [] },
  { login: 'viewer-msk', role: 'viewer', cityScope: ['Москва'] },
], null, 2));

const result = spawnSync(process.execPath, ['scripts/city-audit-report.js', '--json'], {
  cwd: path.resolve(__dirname, '..'),
  env: { ...process.env, REPORT_FORM_CONFIG_PATH: configPath, REPORT_FORM_SUBMISSIONS_PATH: submissionsPath, AUTH_USERS_PATH: usersPath },
  encoding: 'utf8',
});

assert.strictEqual(result.status, 0, result.stderr);
const report = JSON.parse(result.stdout);
assert.ok(report.knownCities.includes('Москва'));
assert.deepStrictEqual(report.usersWithoutCity, [{ index: 1, login: 'viewer-empty', role: 'viewer' }]);
assert.ok(report.reportForm.emptyFioCities.includes('Санкт-Петербург'));
assert.deepStrictEqual(report.reportForm.unknownFioCities, ['Неизвестный']);
assert.deepStrictEqual(report.reportForm.missingCityRows, [{ id: 1, fio: 'Missing City' }]);
assert.deepStrictEqual(report.reportForm.unknownCityRows, [{ id: 3, city: 'Город X', fio: 'Unknown City' }]);
assert.strictEqual(report.reportForm.totals.submissions, 3);
assert.strictEqual(report.reportForm.totals.missingCityRows, 1);
assert.strictEqual(report.reportForm.totals.unknownCityRows, 1);

console.log('cityAuditReport.test.js passed');
