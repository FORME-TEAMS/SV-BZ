const assert = require('assert');
const { listCities, normalizeCityName, normalizeCityScope, cityKey } = require('../services/cityDirectory');

assert.ok(listCities().some((city) => city.name === 'Москва'));
assert.ok(listCities().some((city) => city.name === 'Казань'));
assert.ok(listCities().some((city) => city.name === 'Екатеринбург'));
assert.ok(listCities().some((city) => city.name === 'Новосибирск'));

assert.strictEqual(normalizeCityName('мск'), 'Москва');
assert.strictEqual(normalizeCityName('SPB'), 'Санкт-Петербург');
assert.deepStrictEqual(normalizeCityScope('', 'manager'), ['Москва']);
assert.deepStrictEqual(normalizeCityScope('', 'admin'), []);
assert.deepStrictEqual(normalizeCityScope(['мск', 'Москва', 'Питер'], 'manager'), ['Москва', 'Санкт-Петербург']);
assert.strictEqual(cityKey('Москва г.'), cityKey('Москва'));
assert.strictEqual(cityKey('ЕКБ'), cityKey('Екатеринбург'));
assert.strictEqual(cityKey('НСК'), cityKey('Новосибирск'));

console.log('cityDirectory.test.js passed');
