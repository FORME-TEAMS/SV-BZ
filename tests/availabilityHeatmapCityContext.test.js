const assert = require('assert');
const fs = require('fs');

const availabilityRoute = fs.readFileSync('routes/availabilityMap.js', 'utf8');
const heatmapRoute = fs.readFileSync('routes/heatmap.js', 'utf8');
const availabilityHtml = fs.readFileSync('public/availability-map.html', 'utf8');
const availabilityJs = fs.readFileSync('public/availability-map.js', 'utf8');
const heatmapHtml = fs.readFileSync('public/heatmap.html', 'utf8');
const heatmapJs = fs.readFileSync('public/heatmap.js', 'utf8');

assert.ok(availabilityRoute.includes('function availabilityCityMeta'), 'availability route should centralize city meta');
assert.ok(availabilityRoute.includes("require('../services/cityMeta')"), 'availability route should use shared city meta helper');
assert.ok(availabilityRoute.includes("allCitiesLabel: selected.allCities ? 'Все доступные города' : 'Все города'"), 'availability all-cities label should be explicit through shared helper');
assert.ok(availabilityRoute.includes('...cityMeta, cityStats'), 'availability audit should persist city meta');
assert.ok(availabilityRoute.includes('...cityMeta });'), 'availability preview response should expose city meta');
assert.ok(availabilityHtml.includes('id="availabilityCityScopeStatus"'), 'availability page should have city context status region');
assert.ok(availabilityJs.includes('function availabilityCityScopeBadgeHtml'), 'availability page should render shared city badge');
assert.ok(availabilityJs.includes('renderAvailabilityCityScopeStatus(data)'), 'availability successful preview should refresh city context');
assert.ok(availabilityJs.includes('finance-city-scope-badge'), 'availability badge should use shared class');

assert.ok(heatmapRoute.includes('function heatmapCityMeta'), 'heatmap route should centralize city meta');
assert.ok(heatmapRoute.includes("require('../services/cityMeta')"), 'heatmap route should use shared city meta helper');
assert.ok(heatmapRoute.includes("buildCityMeta({ scope, cityFilter: city || '', allCitiesLabel: 'Все города' })"), 'heatmap route should build city meta with shared helper');
assert.ok(heatmapRoute.includes('...opts.cityMeta'), 'heatmap responses should expose city meta');
assert.ok(heatmapHtml.includes('id="heatmapCityScopeStatus"'), 'heatmap page should have city context status region');
assert.ok(heatmapJs.includes('function heatmapCityScopeBadgeHtml'), 'heatmap page should render shared city badge');
assert.ok(heatmapJs.includes('renderHeatmapCityScopeStatus(data)'), 'heatmap operations response should refresh city context');
assert.ok(heatmapJs.includes('cityScope: mapData.cityScopeLabel'), 'heatmap GeoJSON metadata should include applied city scope');
assert.ok(heatmapJs.includes('Применённый cityScope'), 'heatmap status should explain applied city scope');

console.log('availabilityHeatmapCityContext.test.js passed');
