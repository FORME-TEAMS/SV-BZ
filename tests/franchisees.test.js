const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const { parseCsvText, buildCsv } = require('../services/csvService');
const directory = require('../services/franchiseDirectory');
const { mapVendingsRows, getVendingsIndex } = require('../services/vendingsIndexService');
const { parseVendingsForPolygonStats, buildPolygonStats } = require('../services/polygonStatsService');
const { parseVendings } = require('../services/polygonMachineFilterService');
const { canAccessCity, filterRowsByUserCity } = require('../services/authService');
const { parseFlexibleBuffer } = require('../services/nrpService');
const { calculateSalary } = require('../services/salaryCalculator');
const { migrateJson } = require('../scripts/migrate-franchisees');
const A = '3aa113db-f4af-44d2-94e1-714de13e2d9d';
const B = '4f8691e2-73e4-4a10-810b-aeb3b087479a';
const M = directory.DEFAULT_FRANCHISEE_ID;
const S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
const C = 'd6292266-0163-443d-ba68-ae5250b15fe2';
const headers = 'park_id display_number vending_type cells_total serial_number imei status firmware server_properties has_wifi wifi_enabled wifi_properties has_display use_swallow_button mno iccid rssi rat apn_properties volume placement_status managed_by owned_by reward created_at updated_at deleted_at color id location_id tariff_id franchisee_id beacon_mac revision is_outdoor article contractor_id'.split(' ');
const record = (number, franchiseeId, extra = {}) => ({
  display_number: number, franchisee_id: franchiseeId, vending_type: 'nas_rus',
  cells_total: '16', status: 'ok', id: 'bc535d16-1144-4376-bf67-f6f9a51b4d47',
  location_id: 'ed8dd91d-fcdc-4858-8473-b2fd30c71e0a', volume: '0',
  updated_at: '2026-10-08T11:45:37.933 +0300', apn_properties: '[{"apn":"internet","index":0}]',
  ...extra
});
const fixture = (rows, selectedHeaders = headers) => buildCsv(selectedHeaders, rows, { delimiter: ',' });
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.franchisees-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('new 37-column vending schema uses UUID and does not invent absent data', () => {
  const [row] = mapVendingsRows(parseCsvText(fixture([record('2705', A)])));
  assert.equal(row.displayNumber, '2705');
  assert.equal(row.franchiseeId, A);
  assert.equal(row.franchiseeName, 'EMPERIAL TRADE');
  assert.equal(row.vendingType, 'nas_rus');
  assert.equal(row.totalCells, 16);
  assert.equal(row.locationId, 'ed8dd91d-fcdc-4858-8473-b2fd30c71e0a');
  assert.equal(row.placeName, '');
  assert.ok(Number.isNaN(row.lat));
  assert.ok(Number.isNaN(row.lon));
  assert.ok(Number.isNaN(row.freeCells));
  assert.equal(row.dustPercent, null);
  assert.equal(row.isFull, false);
  assert.equal(row.offlineHours, null);
});
test('column order and conflicting display names do not change ownership', () => {
  const columns = [...headers, 'franchisee_name'].reverse();
  const [row] = mapVendingsRows(parseCsvText(fixture([record('5536', B, { franchisee_name: 'EMPERIAL TRADE' })], columns)));
  assert.equal(row.displayNumber, '5536');
  assert.equal(row.status, 'ok');
  assert.equal(row.franchiseeId, B);
  assert.equal(row.franchiseeName, 'Казань, ИП Кабатова В.В.');
});
test('missing franchisee_id never falls back to franchisee_name', () => {
  const [row] = mapVendingsRows(parseCsvText('display_number,franchisee_name,status\n108455,EMPERIAL TRADE,ok'));
  assert.equal(row.franchiseeId, '');
  assert.equal(row.franchiseeName, '');
  assert.ok(Number.isNaN(row.totalCells));
});
test('shared file is isolated by ID across scopes/cache switches, deleted rows excluded', (t) => {
  const root = temporary(t);
  fs.writeFileSync(path.join(root, 'vendings.csv'), fixture([
    record('1', A), record('2', B), record('3', M),
    record('4', A, { deleted_at: '2026-10-01' })
  ]));
  assert.deepEqual(getVendingsIndex(root, { franchiseeId: A }).rows.map((row) => row.displayNumber), ['1']);
  assert.deepEqual(getVendingsIndex(root, { franchiseeId: B }).rows.map((row) => row.displayNumber), ['2']);
  assert.deepEqual(getVendingsIndex(path.join(root, 'msk')).rows.map((row) => row.displayNumber), ['3']);
  assert.deepEqual(getVendingsIndex(root, { franchiseeId: A }).rows.map((row) => row.displayNumber), ['1']);
});
test('MSK, SPB and SOCHI only use common vending despite newer local copies', (t) => {
  const root = temporary(t);
  const sharedFile = path.join(root, 'vendings.csv');
  fs.writeFileSync(sharedFile, fixture([record('101', M), record('202', S), record('303', C)]));
  const { pickLatestVendingsFile, describeVendingsSource } = require('../services/vendingsFileService');
  for (const [folder, number, id] of [['msk', '101', M], ['spb', '202', S], ['sochi', '303', C]]) {
    const scopedDir = path.join(root, folder);
    fs.mkdirSync(scopedDir);
    fs.writeFileSync(path.join(scopedDir, 'vendings (999).csv'), fixture([record('STALE', id)]));
    assert.equal(pickLatestVendingsFile(scopedDir).fullPath, sharedFile);
    assert.equal(describeVendingsSource(scopedDir).dataDir, root);
    const index = getVendingsIndex(scopedDir);
    assert.equal(index.source.fullPath, sharedFile);
    assert.deepEqual(index.rows.map((row) => row.displayNumber), [number]);
    assert.equal(index.metadata.franchiseeId, id);
    assert.deepEqual(getVendingsIndex(path.join(root, folder.toUpperCase())).rows.map((row) => row.displayNumber), [number]);
  }
  fs.unlinkSync(sharedFile);
  for (const folder of ['msk', 'spb', 'sochi']) {
    assert.equal(pickLatestVendingsFile(path.join(root, folder)), null);
    assert.deepEqual(getVendingsIndex(path.join(root, folder)).rows, []);
  }
});
test('all vending parsers read the same schema; maps explicitly report missing coordinates', (t) => {
  const root = temporary(t), file = path.join(root, 'vendings.csv');
  fs.writeFileSync(file, fixture([record('1', A), record('2', B)]));
  const rows = parseVendingsForPolygonStats(file, { franchiseeId: B });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].franchiseeId, B);
  assert.ok(Number.isNaN(rows[0].lat));
  assert.equal(parseVendings(file)[0].franchiseeId, A);
  assert.throws(() => buildPolygonStats({ dataDir: root, city: A }), (error) => error.status === 422 && /location_id/.test(error.message));
});
test('access scopes use IDs, reject a franchise name, unknown or empty explicit scope', () => {
  const user = { role: 'viewer', cityScope: [A] };
  assert.equal(canAccessCity(user, A), true);
  assert.equal(canAccessCity(user, B), false);
  assert.equal(canAccessCity(user, 'EMPERIAL TRADE'), false);
  assert.equal(canAccessCity({ role: 'admin', cityScope: [] }, 'unknown'), false);
  assert.equal(canAccessCity({ role: 'viewer', cityScope: [''] }, A), false);
  assert.deepEqual(filterRowsByUserCity(user, [{ city: A }, { city: B }]), [{ city: A }]);
  assert.equal(directory.resolveFranchiseeId('Москва'), M);
});
test('explicit all-franchise scopes retain the original access policy', () => {
  assert.deepEqual(directory.normalizeFranchiseeScope([], 'manager'), []);
  assert.deepEqual(directory.normalizeFranchiseeScope(undefined, 'manager'), [M]);
  assert.equal(canAccessCity({ role: 'manager', cityScope: [] }, A), true);
});
test('AIR statistics preserve unknown cell counts and offline durations', () => {
  const { stationStats } = require('../services/airPolygonStatsService');
  const result = stationStats([{ status: 'not_responding', totalCells: 16, freeCells: Number.NaN, offlineHours: null }]);
  assert.equal(result.averageFillPercent, null);
  assert.equal(result.filledCells, null);
  assert.equal(result.emptyCells, null);
  assert.equal(result.averageOfflineDays, null);
});
test('renaming a franchise does not change UUID, scope or folder', (t) => {
  const root = temporary(t), filePath = path.join(root, 'franchisees.json');
  directory.saveFranchisee(A, { name: 'Новое название' }, { filePath });
  const changed = directory.listFranchisees({ filePath }).find((row) => row.id === A);
  assert.equal(changed.name, 'Новое название');
  assert.equal(changed.folderCode, A);
  assert.equal(changed.id, A);
  assert.equal(directory.resolveFranchiseeId('Новое название'), 'новое название');
});
test('NRP import reads franchisee_id from new vending export', () => {
  const rows = parseFlexibleBuffer(Buffer.from(fixture([record('108455', A)])));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].displayNumber, '108455');
  assert.equal(rows[0].city, A);
  assert.equal(rows[0].franchiseeId, A);
  assert.equal(rows[0].franchiseeName, 'EMPERIAL TRADE');
});
test('salary ownership comes from vending, even when task region contradicts it', async (t) => {
  const root = temporary(t);
  fs.writeFileSync(path.join(root, 'vendings.csv'), fixture([record('108455', A), record('5536', B)]));
  const tasks = path.join(root, 'tasks.csv');
  fs.writeFileSync(tasks, buildCsv(
    ['ID задачи', 'ФИО исполнителя', 'Тип задачи', 'Номер аппарата', 'Регион', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'],
    [
      ['1', 'Первый Сотрудник', 'Загрузка аппарата', '108455', 'Казань', '2026-10-08T10:00:00', '2026-10-08T10:01:00', 'Выполнена', '2026-10-08T10:15:00'],
      ['2', 'Второй Сотрудник', 'Загрузка аппарата', '5536', 'Москва', '2026-10-08T11:00:00', '2026-10-08T11:01:00', 'Выполнена', '2026-10-08T11:15:00']
    ], { delimiter: ';' }));
  const result = await calculateSalary(tasks, fs, 30, 'general', undefined, { allowedCities: [A], vendingsDataDir: root });
  assert.equal(result.employees.size, 1);
  assert.equal(result.cityStats.filteredByCity, 1);
});
test('heatmap ownership and metadata use vending UUIDs regardless of operation region', (t) => {
  const root = temporary(t);
  const columns = [...headers, 'location_latitude', 'location_longitude'];
  fs.writeFileSync(path.join(root, 'vendings.csv'), fixture([
    record('1', A, { location_latitude: '55.7', location_longitude: '37.6' }),
    record('2', B, { location_latitude: '55.8', location_longitude: '37.7' })
  ], columns));
  fs.writeFileSync(path.join(root, 'operations_export_2026_10_13T12_00_00.csv'), buildCsv(
    ['Номер аппарата', 'ФИО', 'Дата', 'Регион'],
    [['1', 'Иван', '2026-10-13', 'Санкт-Петербург'], ['2', 'Пётр', '2026-10-13', 'Москва']],
    { delimiter: ';' }
  ));
  const { buildOperationsHeatmap } = require('../services/heatmapService');
  const result = buildOperationsHeatmap('', { dataDir: root, city: A });
  assert.deepEqual(result.points.map((row) => row.displayNumber), ['1']);
  assert.deepEqual(result.availableFranchisees, [A]);
  assert.deepEqual(result.availableCities, [A]);
  assert.equal(result.cityStats.filteredByCity, 1);
  assert.equal(result.cityStats.unknownCity, 0);
});
test('selector labels preserve UUID values', () => {
  const context = { window: {}, document: { addEventListener() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/franchisees.js'), 'utf8'), context);
  assert.equal(context.window.Franchisees.label(A), 'EMPERIAL TRADE');
  assert.equal(context.window.Franchisees.id(A), A);
  assert.equal(context.window.Franchisees.records.length, 165);
});
test('directory API respects user scopes and gives names with IDs', async (t) => {
  const app = express();
  app.use((req, _res, next) => { req.authUser = { role: 'viewer', cityScope: [A] }; next(); });
  app.use(require('../routes'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/franchisees');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.franchisees.map((row) => [row.id, row.name]), [[A, 'EMPERIAL TRADE']]);
});
test('legacy JSON migration is targeted and idempotent', () => {
  const old = { city: 'Москва', description: 'Москва', cityScope: ['Москва', 'Сочи'], fioOptionsByCity: { 'Москва': ['Иван'] } };
  const next = migrateJson(old);
  assert.equal(next.city, M);
  assert.equal(next.description, 'Москва');
  assert.deepEqual(next.fioOptionsByCity[M], ['Иван']);
  assert.deepEqual(migrateJson(next), next);
});
