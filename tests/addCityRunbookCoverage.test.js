const assert = require('assert');
const fs = require('fs');

const doc = fs.readFileSync('docs/add-city-runbook.md', 'utf8');
const packageJson = fs.readFileSync('package.json', 'utf8');

assert.ok(doc.includes('npm run validate:city-directory:json'));
assert.ok(doc.includes('npm run audit:cities:json'));
assert.ok(doc.includes('npm run audit:report-form-cities:json'));
assert.ok(doc.includes('/data/<city-code>/'));
assert.ok(doc.includes('multi-select'));
assert.ok(doc.includes('chips активного `cityScope`'));
assert.ok(doc.includes('docs/city-rollback-plan.md'));
assert.ok(doc.includes('debugCity=1'));
assert.ok(doc.includes('applied city scope'));
assert.ok(packageJson.includes('node tests/addCityRunbookCoverage.test.js'));

console.log('addCityRunbookCoverage.test.js passed');
