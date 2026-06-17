const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/reportForm.js', 'utf8');
const observability = fs.readFileSync('services/observability.js', 'utf8');
const contract = fs.readFileSync('tests/reportFormApi.contract.test.js', 'utf8');

assert.ok(observability.includes('csvUnknownCityRows'));
assert.ok(observability.includes('function recordCsvUnknownCityRows'));
assert.ok(route.includes('recordCsvUnknownCityRows(cityValueDiagnostics.reasons.unknown_city)'));
assert.ok(route.includes('cityValueDiagnostics = buildCityValueDiagnostics(rows'));
assert.ok(route.includes('cityValueDiagnostics, category'));
assert.ok(route.includes("'unknown_city_rows'"));
assert.ok(contract.includes('unknown_city_rows'));
assert.ok(contract.includes('cityValueDiagnostics.reasons.unknown_city'));

console.log('reportFormCsvCityMetrics.test.js passed');
