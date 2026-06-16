const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/reportForm.js', 'utf8');
const contract = fs.readFileSync('tests/reportFormApi.contract.test.js', 'utf8');

assert.ok(route.includes('function publicReportFormConfig(config = {})'));
assert.ok(route.includes('const activeCities = reportFormCities()'));
assert.ok(route.includes('Object.fromEntries(activeCities.map'));
assert.ok(route.includes('fioOptions: flattenFioOptionsByCity(fioOptionsByCity)'));
assert.ok(route.includes('unknownFioCities: []'));
assert.ok(route.includes('res.json(publicReportFormConfig(await loadConfig()))'));
assert.ok(route.includes("router.get('/report-form/config'"));
assert.ok(contract.includes("assert.strictEqual(res.data.fioOptionsByCity['Неизвестный город'], undefined)"));
assert.ok(contract.includes("assert.deepStrictEqual(res.data.fioOptionsByCity['Неизвестный город'], ['Старый сотрудник'])"));

console.log('reportFormPublicConfigSanitization.test.js passed');
