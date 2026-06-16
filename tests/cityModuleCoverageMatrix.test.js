const assert = require('assert');
const fs = require('fs');

const doc = fs.readFileSync('docs/city-module-coverage-matrix.md', 'utf8');
const packageJson = fs.readFileSync('package.json', 'utf8');

for (const moduleName of ['report-form public/admin', 'settings users', 'salary', 'NRP', 'compensations', 'consumables', 'tasks', 'daily-check', 'polygon stats', 'heatmap']) {
  assert.ok(doc.includes(moduleName), `missing module ${moduleName}`);
}
assert.ok(doc.includes('P0: 6 open'));
assert.ok(doc.includes('P1: 6 open'));
assert.ok(doc.includes('P2: 5 open'));
assert.ok(doc.includes('P3: 5 open'));
assert.ok(doc.includes('Next 50-task execution target'));
assert.ok(doc.includes('Москва vs Санкт-Петербург'));
assert.ok(packageJson.includes('node tests/cityModuleCoverageMatrix.test.js'));

console.log('cityModuleCoverageMatrix.test.js passed');
