const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/reportForm.js', 'utf8');
const contract = fs.readFileSync('tests/reportFormApi.contract.test.js', 'utf8');

assert.ok(route.includes("String(req.query.debugCity || '') === '1'"));
assert.ok(route.includes('response.cityDebug'));
assert.ok(route.includes('enabled: true'));
assert.ok(route.includes('diagnostics: buildCityValueDiagnostics(rows'));
assert.ok(route.includes('scope: response.cityScope'));
assert.ok(route.includes('filter: response.cityFilter'));
assert.ok(contract.includes('/api/report-form/submissions?debugCity=1'));
assert.ok(contract.includes('cityDebug.diagnostics.reasons.missing_city'));
assert.ok(contract.includes('cityDebug.diagnostics.samples.missing_city'));

console.log('reportFormCityDebug.test.js passed');
