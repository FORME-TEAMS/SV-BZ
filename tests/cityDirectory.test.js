const assert = require('assert');
const { listCities, normalizeCityName, normalizeCityScope, cityKey } = require('../services/cityDirectory');

assert.ok(listCities().some((city) => city.name === 'Москва'));
assert.strictEqual(normalizeCityName('мск'), 'Москва');
assert.strictEqual(normalizeCityName('SPB'), 'Санкт-Петербург');
assert.deepStrictEqual(normalizeCityScope('', 'manager'), ['Москва']);
assert.deepStrictEqual(normalizeCityScope('', 'admin'), []);
assert.deepStrictEqual(normalizeCityScope(['мск', 'Москва', 'Питер'], 'manager'), ['Москва', 'Санкт-Петербург']);
assert.strictEqual(cityKey('Москва г.'), cityKey('Москва'));
console.log('cityDirectory.test.js passed');
