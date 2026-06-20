const assert = require('assert');
const { cityScopeLabel, cityMeta } = require('../services/cityMeta');

assert.strictEqual(cityScopeLabel(['Москва', 'Казань']), 'Москва, Казань');
assert.strictEqual(cityScopeLabel([], 'Все доступные города'), 'Все доступные города');
assert.deepStrictEqual(cityMeta({ scope: ['Москва'], cityFilter: '' }), { cityScope: ['Москва'], cityScopeLabel: 'Москва', cityFilter: '' });
assert.deepStrictEqual(cityMeta({ scope: ['Москва', 'Казань'], cityFilter: 'Казань', allCities: ['Москва', 'Казань'] }), { cityScope: ['Москва', 'Казань'], cityScopeLabel: 'Казань', cityFilter: 'Казань', allCities: ['Москва', 'Казань'] });

console.log('cityMeta.test.js passed');
