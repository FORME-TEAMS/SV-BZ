const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/polygonMachineFilter.js', 'utf8');
const frontend = fs.readFileSync('public/polygon-machine-filter.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(route.includes('function polygonMachineFilterCityMeta'), 'route should centralize city meta');
assert.ok(route.includes('...opts.cityMeta, polygons'), 'polygons endpoint should expose city meta');
assert.ok(route.includes('const response = { ...result, ...opts.cityMeta }'), 'filter response should expose city meta');
assert.ok(route.includes("action: 'filter_csv'"), 'filter should write audit action');
assert.ok(route.includes('filteredRowsCount: result.filteredRowsCount'), 'audit should store filtered row count');
assert.ok(route.includes('missingInVendingsCount: result.missingInVendingsCount'), 'audit should store missing-vendings count');
assert.ok(frontend.includes('let polygonMachineFilterCityMeta'), 'frontend should keep city meta state');
assert.ok(frontend.includes('updatePolygonMachineFilterCityMeta(data)'), 'frontend should refresh city meta from polygons endpoint');
assert.ok(frontend.includes('updatePolygonMachineFilterCityMeta(result || {})'), 'frontend should refresh city meta from filter result');
assert.ok(frontend.includes('город ${polygonMachineFilterCityMeta.cityScopeLabel}'), 'success status should mention applied city scope');
assert.ok(frontend.includes('polygonMachineFilterCityMeta.cityFilter'), 'fallback export filename should include city filter');
assert.ok(pkg.includes('tests/polygonMachineFilterCityMeta.test.js'), 'npm test should include polygon-machine-filter city meta regression');

console.log('polygonMachineFilterCityMeta.test.js passed');
