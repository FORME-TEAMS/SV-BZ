const assert = require('assert');
const { spawnSync } = require('child_process');

const result = spawnSync(process.execPath, ['scripts/city-directory-validate.js', '--json'], { encoding: 'utf8' });
assert.strictEqual(result.status, 0, result.stderr || result.stdout);
const report = JSON.parse(result.stdout);
assert.strictEqual(report.ok, true);
assert.ok(report.activeCities.includes('Москва'));
assert.ok(report.activeCities.includes('Санкт-Петербург'));
assert.strictEqual(report.duplicateKeys.length, 0);
assert.strictEqual(report.duplicateAliases.length, 0);
assert.strictEqual(report.invalidResolutions.length, 0);
assert.strictEqual(report.errors, 0);

console.log('cityDirectoryValidateCli.test.js passed');
