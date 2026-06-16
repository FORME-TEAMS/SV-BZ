const assert = require('assert');
const { listCities, normalizeCityName, normalizeCityScope, cityKey } = require('../services/cityDirectory');

assert.ok(listCities().some((city) => city.name === 'Москва'));
assert.ok(listCities().some((city) => city.name === 'Санкт-Петербург'));
assert.ok(listCities().some((city) => city.name === 'Сочи'));
assert.ok(!listCities().some((city) => city.name === 'Московская область'));

assert.strictEqual(normalizeCityName('мск'), 'Москва');
assert.strictEqual(normalizeCityName('Московская область'), 'Москва');
assert.strictEqual(normalizeCityName('SPB'), 'Санкт-Петербург');
assert.deepStrictEqual(normalizeCityScope('', 'manager'), ['Москва']);
assert.deepStrictEqual(normalizeCityScope('', 'admin'), []);
assert.deepStrictEqual(normalizeCityScope([], 'manager'), []);
assert.deepStrictEqual(normalizeCityScope(['мск', 'Москва', 'Питер'], 'manager'), ['Москва', 'Санкт-Петербург']);
assert.strictEqual(cityKey('Москва г.'), cityKey('Москва'));
assert.strictEqual(cityKey('Московская область'), cityKey('Москва'));
assert.strictEqual(cityKey('Sochi'), cityKey('Сочи'));

console.log('cityDirectory.test.js passed');
