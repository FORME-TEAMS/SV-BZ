const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/compensations.js', 'utf8');
const contract = fs.readFileSync('tests/financeOpsApi.contract.test.js', 'utf8');
const migration = fs.readFileSync('migrations/021_compensations_entry_type.sql', 'utf8');

assert.ok(route.includes('function compensationCityMeta'));
assert.ok(route.includes("require('../services/cityMeta')"));
assert.ok(route.includes("buildCityMeta({ scope, cityFilter, allCitiesLabel: 'Все города' })"));
assert.ok(route.includes('cityFilter'));
assert.ok(route.includes("'applied_city_scope'"));
assert.ok(route.includes("'applied_city_filter'"));
assert.ok(route.includes('buildCompensationsCsv(employees, cityMeta, allReasons)'));
assert.ok(route.includes('adjustmentReasons'), 'meta should expose configurable adjustment reasons');
assert.ok(route.includes('reasonOptions: allReasons'), 'stats should expose dynamic reason columns');
assert.ok(route.includes('Некорректная причина корректировки'), 'backend should validate adjustment reasons separately');
assert.ok(route.includes('ENTRY_TYPES'));
assert.ok(route.includes('entry_type'));
assert.ok(route.includes('entryTypeLabel'));
assert.ok(migration.includes('entry_type'));
assert.ok(migration.includes('compensation'));
assert.ok(route.includes('action: \'export_csv\''));
assert.ok(route.includes('...cityMeta'));
assert.ok(contract.includes('res.data.cityScope'));
assert.ok(contract.includes('applied_city_scope;applied_city_filter;ФИО;Вендинг пользователя;Город;Роль;Тип'));

console.log('compensationsCityScopeMeta.test.js passed');
