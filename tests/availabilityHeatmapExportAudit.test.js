const assert = require('assert');
const fs = require('fs');

const heatmapRoute = fs.readFileSync('routes/heatmap.js', 'utf8');
const availabilityHtml = fs.readFileSync('public/availability-map.html', 'utf8');
const availabilityJs = fs.readFileSync('public/availability-map.js', 'utf8');
const packageJson = fs.readFileSync('package.json', 'utf8');

assert.ok(heatmapRoute.includes("const { logAudit } = require('../services/auditService')"), 'heatmap route should import audit logger');
assert.ok(heatmapRoute.includes("action: 'upload_files'"), 'heatmap upload should write audit action');
assert.ok(heatmapRoute.includes('savedFiles.push'), 'heatmap upload should report saved files');
assert.ok(heatmapRoute.includes('after: { ...opts.cityMeta, savedFiles, files }'), 'heatmap upload audit should include city meta');
assert.ok(heatmapRoute.includes('return res.json({ success: true, city: opts.city, ...opts.cityMeta, savedFiles, files })'), 'heatmap upload response should expose saved files and city meta');

assert.ok(availabilityHtml.includes('id="downloadAvailabilityGeoJsonBtn"'), 'availability page should expose GeoJSON download button');
assert.ok(availabilityJs.includes('function downloadAvailabilityGeoJson'), 'availability frontend should implement GeoJSON download');
assert.ok(availabilityJs.includes('isValidAvailabilityGeoJson'), 'availability frontend should validate GeoJSON export shape');
assert.ok(availabilityJs.includes('cityScope: lastAvailabilityData.cityScopeLabel'), 'availability GeoJSON metadata should include applied city scope');
assert.ok(availabilityJs.includes('cityFilter: lastAvailabilityData.cityFilter'), 'availability GeoJSON metadata should include applied city filter');
assert.ok(availabilityJs.includes("setAvailabilityStatus('GeoJSON экспортирован'"), 'availability download should confirm successful export');
assert.ok(availabilityJs.includes("document.getElementById('downloadAvailabilityGeoJsonBtn')?.addEventListener('click', downloadAvailabilityGeoJson)"), 'availability download button should be wired');
assert.ok(packageJson.includes('tests/availabilityHeatmapExportAudit.test.js'), 'npm test should include export/audit regression');

console.log('availabilityHeatmapExportAudit.test.js passed');
