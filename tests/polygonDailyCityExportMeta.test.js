const assert = require('assert');
const fs = require('fs');

const dailyRoute = fs.readFileSync('routes/dailyCheck.js', 'utf8');
const polygonRoute = fs.readFileSync('routes/polygonStats.js', 'utf8');
const dailyJs = fs.readFileSync('public/daily-check.js', 'utf8');
const polygonJs = fs.readFileSync('public/polygon-stats.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(dailyRoute.includes('function dailyCheckCityMeta'), 'daily-check route should centralize city meta');
assert.ok(dailyRoute.includes("require('../services/cityMeta')"), 'daily-check route should use shared city meta helper');
assert.ok(dailyRoute.includes("buildCityMeta({ scope, cityFilter: city || '', allCitiesLabel: 'Все города' })"), 'daily-check route should build city meta with shared helper');
assert.ok(dailyRoute.includes('...opts.cityMeta'), 'daily-check responses should expose city meta');
assert.ok(dailyRoute.includes('result: { ...result, ...opts.cityMeta }'), 'daily-check collect result should carry city meta');
assert.ok(dailyJs.includes('let dailyCheckCityMeta'), 'daily-check frontend should keep city meta state');
assert.ok(dailyJs.includes("'applied_city_scope', 'applied_city_filter'"), 'daily-check CSV should include applied city columns');
assert.ok(dailyJs.includes('dailyCheckCityMeta.cityScopeLabel'), 'daily-check CSV rows should include applied city scope');

assert.ok(polygonRoute.includes('function polygonStatsCityMeta'), 'polygon-stats route should centralize city meta');
assert.ok(polygonRoute.includes('...polygonStatsCityMeta(req)'), 'polygon-stats responses should expose city meta');
assert.ok(polygonJs.includes('let polygonStatsCityMeta'), 'polygon-stats frontend should keep city meta state');
assert.ok(polygonJs.includes("'applied_city_scope', 'applied_city_filter', 'Период дней'"), 'polygon-stats stats CSV should include applied city columns');
assert.ok(polygonJs.includes("'applied_city_scope', 'applied_city_filter', 'Широта'"), 'polygon-stats visible machines CSV should include applied city columns');
assert.ok(polygonJs.includes('updatePolygonStatsCityMeta(summary)'), 'polygon-stats summary load should refresh city meta');
assert.ok(pkg.includes('tests/polygonDailyCityExportMeta.test.js'), 'npm test should include polygon/daily city export regression');

console.log('polygonDailyCityExportMeta.test.js passed');
