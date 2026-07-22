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
assert.ok(route.includes('byDisplayCity'));
assert.ok(route.includes("return onlineStatuses.byDisplayCity.get(onlineStatusKey(displayNumber, record?.city || 'Москва')) || ''"));
assert.ok(route.includes("const filtered = await nrpRepository.listForExport({ tab: 'all', cityScope })"));
assert.ok(route.includes("filename=\"nrp_all_"));
assert.ok(route.includes('resolveCityDataDir(rootDir, city)'));
assert.ok(route.includes('placeName: row.placeName || row.name ||'));
assert.ok(route.includes('city: row.city || city ||'));
assert.ok(route.includes("address: row.address || ''"));
assert.ok(route.includes("Аппарат не найден в vendings"));

console.log('nrpVendingLookupStatic.test.js passed');
