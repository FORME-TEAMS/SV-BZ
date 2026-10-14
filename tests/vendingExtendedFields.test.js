process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const express = require('express');
const { parseCsvText, buildCsv } = require('../services/csvService');
const { parseVendingDateMs, offlineInfo } = require('../services/vendingOffline');
const { mapVendingsRows, getVendingsIndex } = require('../services/vendingsIndexService');
const { parseVendingsForPolygonStats } = require('../services/polygonStatsService');
const { parseVendings } = require('../services/polygonMachineFilterService');
const { decorateStreetWorkerMachines } = require('../services/streetWorkersService');
const { stationStats } = require('../services/airPolygonStatsService');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const now = new Date('2026-10-14T09:43:24Z');
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.vending-fields-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const headers = ['display_number', 'franchisee_id', 'status', 'priority', 'location_name', 'latitude', 'longitude', 'offline_since', 'offline_hours'];
const rows = [
  ['1', M, 'not_responding', 'high', 'Сююмбике', '55.78227233886719', '49.11143112182617', '10/2/26 18:02', '282.69'],
  ['2', M, 'ok', 'low', 'Люди Любят', '43.01828384399414', '44.6664924621582', '', ''],
  ['3', M, 'not_responding', 'medium', 'Нет даты', '55.5', '37.5', '', '3.01'],
  ['4', M, 'not_responding', 'minor', 'Нет длительности', '55.6', '37.6', '', ''],
  ['5', M, 'not_responding', 'low', 'Офис', '53.93935012817383', '27.600990295410156', '', '1195.36']
];
test('export slash dates are M/D/YY in Moscow regardless of server timezone', () => {
  for (const [value, expected] of [
    ['10/2/26 18:02', '2026-10-02T15:02:00.000Z'],
    ['7/1/26 20:39', '2026-07-01T17:39:00.000Z'],
    ['2/24/26 17:32', '2026-02-24T14:32:00.000Z'],
    ['7/22/26 10:30', '2026-07-22T07:30:00.000Z'],
    ['8/25/26 17:22', '2026-08-25T14:22:00.000Z'],
    ['2026-10-02 18:02:00', '2026-10-02T15:02:00.000Z'],
    ['2026-10-02T18:02:00+03:00', '2026-10-02T15:02:00.000Z']
  ]) assert.equal(new Date(parseVendingDateMs(value)).toISOString(), expected, value);
  for (const value of ['', '31/12/26 12:00', '2/30/26 12:00', '10/2/26 25:00']) assert.ok(Number.isNaN(parseVendingDateMs(value)));
  const script = "process.stdout.write(String(require('./services/vendingOffline').parseVendingDateMs('10/2/26 18:02')))";
  for (const TZ of ['UTC', 'America/New_York', 'Europe/Moscow']) {
    assert.equal(execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, TZ } }).toString(), String(parseVendingDateMs('10/2/26 18:02')));
  }
});
test('new location/coordinate/offline columns work in every vending reader', (t) => {
  const dir = temporary(t), file = path.join(dir, 'vendings.csv');
  const csv = buildCsv(headers, rows, { delimiter: '\t' });
  fs.writeFileSync(file, csv);
  const readers = [mapVendingsRows(parseCsvText(csv), { now }), parseVendingsForPolygonStats(file, { now }), parseVendings(file, { now })];
  for (const parsed of readers) {
    assert.equal(parsed[0].placeName, 'Сююмбике');
    assert.equal(parsed[0].lat, 55.78227233886719);
    assert.equal(parsed[0].lon, 49.11143112182617);
    assert.equal(parsed[0].offlineSince, '2026-10-02T15:02:00.000Z');
    assert.equal(parsed[0].offlineHours, 282.69);
    assert.equal(parsed[0].isOfflineOver24h, true);
    assert.equal(parsed[1].offlineHours, null);
    assert.equal(parsed[1].offlineSince, '');
    assert.equal(parsed[2].offlineHours, 3.01);
    assert.equal(parsed[3].offlineHours, null);
    assert.equal(parsed[4].offlineHours, 1195.36);
  }
  assert.equal(stationStats([readers[0][0]]).averageOfflineDays, 11.8);
});
test('new fields take precedence over legacy headers; unknowns, future dates and exact thresholds stay honest', () => {
  const csv = 'display_number,status,place_name,location_name,location_latitude,latitude,location_longitude,longitude,offline_since,offline_hours\n1,not_responding,Old,New,1,55.5,2,37.5,,24.01';
  const [item] = mapVendingsRows(parseCsvText(csv), { now });
  assert.equal(item.placeName, 'New'); assert.equal(item.lat, 55.5); assert.equal(item.lon, 37.5);
  for (const hours of ['', 'bad', '-1', 'Infinity']) assert.equal(offlineInfo('not_responding', '', now, '', hours).offlineHours, null);
  assert.equal(offlineInfo('not_responding', '', now, '', '24,01').isOfflineOver24h, true);
  assert.equal(offlineInfo('not_responding', '', now, '', '24').isOfflineOver24h, false);
  assert.equal(offlineInfo('ok', '', now, '10/2/26 18:02', 282.69).offlineHours, null);
  assert.equal(offlineInfo('not_responding', '', now, '10/22/26 18:02', 282.69).offlineHours, null);
  const timestamp = new Date(now.getTime() - 24 * 3600000 - 1).toISOString();
  assert.equal(offlineInfo('not_responding', '', now, timestamp).isOfflineOver24h, true);
});
test('cached indexes recalculate from since while hours-only duration stays the export snapshot', (t) => {
  const dir = temporary(t), file = path.join(dir, 'vendings.csv');
  fs.writeFileSync(file, buildCsv(headers, rows, { delimiter: ',' }));
  for (const reader of [(time) => getVendingsIndex(dir, { franchiseeId: M, now: time }).rows,
    (time) => parseVendingsForPolygonStats(file, { now: time })]) {
    assert.equal(reader(now)[0].offlineHours, 282.69);
    const later = reader(new Date(now.getTime() + 3600000));
    assert.equal(later[0].offlineHours, 283.69);
    assert.equal(later[2].offlineHours, 3.01);
  }
  const street = decorateStreetWorkerMachines(['1', '3'], { dataDir: dir, city: M, now: now.getTime() });
  assert.equal(street.machines[0].placeName, 'Сююмбике');
  assert.equal(street.machines[0].offlineHours, 282.69);
  assert.equal(street.machines[1].offlineDurationMs, 3.01 * 3600000);
});
test('real public-map API uses new coordinates and hours-only fallback with 3/24-hour priorities', async (t) => {
  const dir = temporary(t);
  fs.mkdirSync(path.join(dir, 'msk/polygons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'msk/polygons/Катки.geojson'), JSON.stringify({
    type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[20, 40], [60, 40], [60, 65], [20, 65], [20, 40]]] }
  }));
  fs.writeFileSync(path.join(dir, 'vendings.csv'), buildCsv(headers, rows, { delimiter: ',' }));
  const nrpPath = require.resolve('../services/nrpRepository'), routePath = require.resolve('../routes/polygonStats');
  const previous = new Map([nrpPath, routePath].map((file) => [file, require.cache[file]]));
  require.cache[nrpPath] = { id: nrpPath, filename: nrpPath, loaded: true, exports: { listActiveRecords: async () => [] } };
  delete require.cache[routePath];
  const app = express(); app.locals.polygonStatsDataDir = dir; app.locals.polygonStatsNow = now;
  app.use('/api/polygon-stats', require('../routes/polygonStats'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [file, old] of previous) { if (old) require.cache[file] = old; else delete require.cache[file]; }
  });
  async function query(priority) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/polygon-stats/public-map?' + new URLSearchParams({ city: M, priority, state: 'nrp' }));
    assert.equal(response.status, 200);
    return response.json();
  }
  const high = await query('high');
  assert.equal(high.machines[0].placeName, 'Сююмбике');
  assert.equal(high.machines[0].offlineHours, 282.69);
  assert.equal(high.machines[0].offlineSince, '2026-10-02T15:02:00.000Z');
  assert.equal(high.machines[0].lat, 55.78227233886719);
  assert.deepEqual((await query('medium')).machines.map((item) => item.displayNumber), ['3']);
  assert.deepEqual((await query('all')).machines.map((item) => item.displayNumber), ['1', '5']);
});
