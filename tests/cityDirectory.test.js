const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listCities, addCity, clearCityDirectoryCache, normalizeCityName, normalizeCityScope, cityKey } = require('../services/cityDirectory');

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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'city-directory-'));
const cityFile = path.join(tempDir, 'cities.json');
const added = addCity({ name: 'Казань', key: 'kazan', aliases: ['казань', 'kzn'] }, { filePath: cityFile });
assert.strictEqual(added.name, 'Казань');
assert.strictEqual(added.folderCode, 'kazan');
assert.strictEqual(added.timezone, 'Europe/Moscow');
assert.deepStrictEqual(added.modules, {});
assert.ok(added.createdAt);
assert.strictEqual(added.updatedAt, added.createdAt);
assert.ok(listCities({ filePath: cityFile }).some((city) => city.name === 'Казань'));
assert.throws(() => addCity({ name: 'Казань' }, { filePath: cityFile }), /уже есть/);
fs.writeFileSync(cityFile, JSON.stringify({ cities: [{ name: 'Тула', key: 'tula', folderCode: 'tula-custom', aliases: ['tula'], timezone: 'Europe/Moscow', modules: { polygonStats: true } }] }));
clearCityDirectoryCache(cityFile);
assert.ok(listCities({ filePath: cityFile }).some((city) => city.name === 'Тула' && city.folderCode === 'tula-custom' && city.modules.polygonStats === true));
assert.ok(!listCities({ filePath: cityFile }).some((city) => city.name === 'Казань'));

console.log('cityDirectory.test.js passed');
