const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/redList.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(route.includes("require('../services/cityMeta')"), 'red-list route should use shared city meta helper');
assert.match(route, /function redListCityMeta\(req, query = \{\}\)/, 'red-list route should centralize city meta');
assert.ok(route.includes("buildCityMeta({ scope, cityFilter: cityFilter ? normalizeRedListCity(cityFilter) : '', allCitiesLabel: 'Все города' })"), 'red-list route should build city meta with shared helper');
assert.match(route, /res\.json\(\{ specializations: SPECIALIZATIONS, indicators: INDICATORS, cities: allowedCities\(req\), \.\.\.redListCityMeta\(req, req\.query\) \}\)/, 'meta endpoint should expose applied city scope');
assert.match(route, /const cityMeta = redListCityMeta\(req, req\.query\)/, 'CSV export should compute city meta once');
assert.match(route, /after: \{ filters: req\.query, count: rows\.length, \.\.\.cityMeta \}/, 'export audit should store applied city meta');
assert.match(route, /'applied_city_scope', 'applied_city_filter', 'ФИО'/, 'CSV should include applied city columns before business columns');
assert.match(route, /cityMeta\.cityScopeLabel, cityMeta\.cityFilter, row\.fio/, 'CSV rows should include applied city values');
assert.match(pkg, /tests\/redListCityScopeMeta\.test\.js/, 'npm test should run red-list city meta regression');

console.log('redListCityScopeMeta.test.js passed');
