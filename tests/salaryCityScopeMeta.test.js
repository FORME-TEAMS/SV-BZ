const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/salary.js', 'utf8');
const frontend = fs.readFileSync('public/salary.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(route.includes("require('../services/cityMeta')"), 'salary route should use shared city meta helper');
assert.ok(route.includes('function salaryCityMeta'), 'salary route should centralize city meta');
assert.ok(route.includes("buildCityMeta({ scope: cityScope, cityFilter: requestedCity, allCitiesLabel: 'Все города' })"), 'salary route should build city meta with shared helper');
assert.ok(route.includes('const cityMeta = salaryCityMeta(cityScope, requestedCity);'), 'salary upload should compute city meta');
assert.ok(route.includes("'applied_city_scope', 'applied_city_filter'"), 'salary CSV should include applied city columns');
assert.ok(route.includes('applied_city_scope: cityMeta.cityScopeLabel'), 'salary CSV rows should include applied city scope');
assert.ok(route.includes('applied_city_filter: cityMeta.cityFilter'), 'salary CSV rows should include applied city filter');
assert.ok(route.includes('after: { fileName: req.file.originalname, fileType, groupIntervalMinutes, ...cityMeta'), 'salary audit should store city meta');
assert.ok(route.includes('...cityMeta,\n            cityStats'), 'salary upload response should expose city meta');
assert.ok(frontend.includes('finance-city-scope-badge'), 'salary frontend should render city scope badge');
assert.ok(frontend.includes('renderSalaryCityPreviewHtml'), 'salary frontend should preview city scope before calculation');
assert.ok(frontend.includes('data?.cityScopeLabel'), 'salary frontend should prefer API cityScopeLabel in result badge');
assert.match(pkg, /tests\/salaryCityScopeMeta\.test\.js/, 'npm test should run salary city scope regression');

console.log('salaryCityScopeMeta.test.js passed');
