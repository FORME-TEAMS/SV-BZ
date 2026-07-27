const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/nrp.js', 'utf8');

assert.ok(route.includes("router.get('/vending/:displayNumber'"));
assert.ok(route.includes("require('../services/vendingsIndexService')"));
assert.ok(route.includes('function normalizeVendingDisplayNumber'));
assert.ok(route.includes('function findNrpVendingByDisplayNumber'));
assert.ok(route.includes('function vendingRowMatchesCity'));
assert.ok(route.includes('function pickNrpVendingRow'));
assert.ok(route.includes('function onlineStatusKey'));
assert.ok(route.includes('function onlineStatusForRecord'));
assert.ok(route.includes('function normalizeOnlineVendingStatus'));
assert.ok(route.includes("status === 'ok' || status === 'ок'"), 'latin and cyrillic OK should be normalized to online');
assert.ok(route.includes(".sort((a, b) => Number(b.selected.mtimeMs || 0) - Number(a.selected.mtimeMs || 0))"), 'online status should prefer the freshest vendings export');
assert.ok(route.includes('if (!byDisplay.has(displayNumber)) byDisplay.set(displayNumber, status)'), 'older vendings files must not overwrite current statuses');
assert.ok(route.includes('byDisplayCity'));
assert.ok(route.includes('const scoped = onlineStatuses.byDisplayCity.get'));
assert.ok(route.includes('return onlineStatuses.byDisplay.get(displayNumber) ||'));
assert.ok(!route.includes('byDisplayStatusSets'), 'conflicting stale statuses should not hide an online machine from the newest export');
assert.ok(route.includes('onlineChecked: scopedRecords.length'), 'online response should report how many NRP records were checked');
assert.ok(route.includes('const [scopedRecords, base] = await Promise.all'), 'NRP database reads should finish before large vendings files are parsed');
assert.ok(route.includes('const allOnlineRecords = onlineOnly(scopedRecords, online.statuses)'), 'online rows and count should reuse one NRP scan');
assert.ok(route.includes('readVendingStatusesForDisplays'), 'online tab should stream only statuses for NRP machines instead of parsing the full vendings index');
assert.ok(route.includes('await readOnlineVendingStatuses(req, cityScope, scopedRecords)'), 'online status lookup should be asynchronous');
assert.ok(route.includes("const filtered = await nrpRepository.listForExport({ tab: 'all', cityScope })"));
assert.ok(route.includes("filename=\"nrp_all_"));
assert.ok(route.includes('resolveCityDataDir(rootDir, city)'));
assert.ok(route.includes('placeName: row.placeName || row.name ||'));
assert.ok(route.includes('city: row.city || city ||'));
assert.ok(route.includes("address: row.address || ''"));
assert.ok(route.includes("Аппарат не найден в vendings"));
assert.ok(route.includes("router.get('/polygons'"));
assert.ok(route.includes('function filterNrpRecordsByPolygon'));
assert.ok(route.includes('pointInPolygonGeometry'));
assert.ok(route.includes("router.post('/bulk/created-by'"));
assert.ok(route.includes("action: 'bulk_created_by'"));
assert.ok(route.includes('NRP online vendings read failed'));
assert.ok(route.includes('NRP polygon filter failed'));
assert.ok(route.includes('counts: page.counts || {}'));
assert.ok(route.includes('counts: base.counts || {}'));


console.log('nrpVendingLookupStatic.test.js passed');
