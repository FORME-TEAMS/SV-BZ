const assert = require('assert');
const { classifyCityValue, buildCityValueDiagnostics, activeCityNames } = require('../services/cityDiagnostics');

assert.ok(activeCityNames().includes('Москва'));
assert.deepStrictEqual(classifyCityValue('').reason, 'missing_city');
assert.deepStrictEqual(classifyCityValue('мск').reason, 'city_alias');
assert.strictEqual(classifyCityValue('мск').normalizedCity, 'Москва');
assert.deepStrictEqual(classifyCityValue('Москва').reason, 'valid_city');
assert.deepStrictEqual(classifyCityValue('Город X').reason, 'unknown_city');

const diagnostics = buildCityValueDiagnostics([
  { id: 1, city: '', fio: 'Missing' },
  { id: 2, city: 'мск', fio: 'Alias' },
  { id: 3, city: 'Москва', fio: 'Valid' },
  { id: 4, city: 'Город X', fio: 'Unknown' },
], (row) => row.city, { maxSamples: 10 });
assert.deepStrictEqual(diagnostics.reasons, { missing_city: 1, city_alias: 1, unknown_city: 1, valid_city: 1 });
assert.deepStrictEqual(diagnostics.samples.missing_city, [{ id: 1, city: 'Москва', normalizedCity: 'Москва', fio: 'Missing' }]);
assert.deepStrictEqual(diagnostics.samples.city_alias, [{ id: 2, city: 'мск', normalizedCity: 'Москва', fio: 'Alias' }]);
assert.deepStrictEqual(diagnostics.samples.unknown_city, [{ id: 4, city: 'Город X', normalizedCity: 'Город X', fio: 'Unknown' }]);

console.log('cityDiagnostics.test.js passed');
