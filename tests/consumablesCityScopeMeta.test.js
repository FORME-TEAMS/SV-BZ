const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/consumables.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(route.includes("require('../services/cityMeta')"), 'consumables route should use shared city meta helper');
assert.match(route, /function consumablesCityMeta\(req, query = \{\}\)/, 'consumables route should centralize city meta');
assert.ok(route.includes("buildCityMeta({ scope, cityFilter: cityFilter ? normalizeConsumablesCity(cityFilter) : '', allCitiesLabel: 'Все города' })"), 'consumables route should build city meta with shared helper');
assert.match(route, /res\.json\(\{ statuses: STATUSES, cities: allowedCities\(req\), \.\.\.consumablesCityMeta\(req, req\.query\) \}\)/, 'meta endpoint should expose applied city scope');
assert.match(route, /const cityMeta = consumablesCityMeta\(req, req\.query\)/, 'CSV export should compute city meta once');
assert.match(route, /after: \{ filters: req\.query, count: rows\.length, \.\.\.cityMeta \}/, 'export audit should store applied city meta');
assert.match(route, /'applied_city_scope', 'applied_city_filter', 'ФИО'/, 'CSV should include applied city columns before business columns');
assert.match(route, /cityMeta\.cityScopeLabel,\n\s*cityMeta\.cityFilter,\n\s*row\.fio/, 'CSV rows should include applied city values');
assert.match(pkg, /tests\/consumablesCityScopeMeta\.test\.js/, 'npm test should run consumables city meta regression');

console.log('consumablesCityScopeMeta.test.js passed');
