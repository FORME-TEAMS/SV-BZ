const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/tasks.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(route.includes("require('../services/cityMeta')"), 'tasks route should use shared city meta helper');
assert.match(route, /function taskCityMeta\(req, query = \{\}\)/, 'tasks route should centralize city meta');
assert.ok(route.includes("buildCityMeta({ scope, cityFilter: cityFilter ? resolveCity(cityFilter) : '', allCities: allowedTaskCities(req.authUser), allCitiesLabel: 'Все города' })"), 'tasks route should build city meta with shared helper');
assert.match(route, /res\.json\(\{ cities: allowedTaskCities\(req\.authUser\), \.\.\.taskCityMeta\(req, req\.query\) \}\)/, 'meta endpoint should expose applied city scope');
assert.match(route, /const cityMeta = taskCityMeta\(req, req\.query\)/, 'filtered CSV export should compute city meta once');
assert.match(route, /action: 'export_filtered_csv'/, 'filtered export should create an audit event');
assert.match(route, /after: \{ filters: req\.query, count: rows\.length, \.\.\.cityMeta \}/, 'filtered export audit should store applied city meta');
assert.match(route, /'applied_city_scope', 'applied_city_filter', 'ширина'/, 'filtered CSV should include applied city columns before map columns');
assert.match(route, /cityMeta\.cityScopeLabel, cityMeta\.cityFilter, coords\.lat/, 'filtered CSV rows should include applied city values');
assert.match(pkg, /tests\/tasksCityScopeMeta\.test\.js/, 'npm test should run tasks city meta regression');

console.log('tasksCityScopeMeta.test.js passed');
