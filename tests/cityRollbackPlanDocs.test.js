const assert = require('assert');
const fs = require('fs');

const doc = fs.readFileSync('docs/city-rollback-plan.md', 'utf8');
const packageJson = fs.readFileSync('package.json', 'utf8');

assert.ok(doc.includes('# Rollback-план'));
assert.ok(doc.includes('npm run audit:cities:json'));
assert.ok(doc.includes('npm run audit:report-form-cities:json'));
assert.ok(doc.includes('Откат ошибочного алиаса'));
assert.ok(doc.includes('Откат ошибочной миграции legacy city'));
assert.ok(doc.includes('Откат неверного cityScope пользователя'));
assert.ok(doc.includes('city_scope_denied'));
assert.ok(doc.includes('manualReviewRequired'));
assert.ok(doc.includes('JSON-отчёт до rollback'));
assert.ok(packageJson.includes('node tests/cityRollbackPlanDocs.test.js'));

console.log('cityRollbackPlanDocs.test.js passed');
