process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { buildCsv } = require('../services/csvService');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
const A = '3aa113db-f4af-44d2-94e1-714de13e2d9d';
test('no polygons means the whole franchise, without truncation or fallback to another franchise', async (t) => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.no-polygons-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'msk/polygons'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'spb/polygons'), { recursive: true });
  const now = new Date('2026-10-14T12:00:00Z');
  const rows = Array.from({ length: 1005 }, (_, i) =>
    [String(i + 1), M, 'ok', 'high', 'Точка ' + (i + 1), i < 2 ? '55.5' : '56.5', '37.5', '']);
  rows.push(['2001', S, 'ok', 'low', 'СПБ', '59.9', '30.4', '']);
  rows.push(['3001', A, 'ok', 'low', 'EMP', '39.9', '32.8', '']);
  rows.push(['4001', M, 'not_responding', 'high', 'Офлайн 4ч', '55.5', '37.5', '2026-10-14T08:00:00Z']);
  fs.writeFileSync(path.join(dir, 'vendings.csv'), buildCsv(
    ['display_number', 'franchisee_id', 'status', 'priority', 'location_name', 'latitude', 'longitude', 'offline_since'],
    rows, { delimiter: ',' }));
  fs.writeFileSync(path.join(dir, 'vobler.csv'), 'Широта,Долгота,Описание,Подпись\n55.5,37.5,МСК,1\n59.9,30.4,СПБ,2001\n39.9,32.8,EMP,3001\n');
  const nrpPath = require.resolve('../services/nrpRepository'), routePath = require.resolve('../routes/polygonStats');
  const old = new Map([nrpPath, routePath].map((file) => [file, require.cache[file]]));
  require.cache[nrpPath] = { id: nrpPath, filename: nrpPath, loaded: true, exports: { listActiveRecords: async () => [] } };
  delete require.cache[routePath];
  const app = express(); app.locals.polygonStatsDataDir = dir; app.locals.polygonStatsNow = now;
  app.locals.reportFormSubmissionsPath = path.join(dir, 'missing-submissions.json');
  app.use('/api/polygon-stats', require('../routes/polygonStats'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [file, value] of old) { if (value) require.cache[file] = value; else delete require.cache[file]; }
  });
  async function query(city = M, extra = {}, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/polygon-stats/public-map?' +
      new URLSearchParams({ city, state: 'all', priority: 'all', ...extra }));
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }
  let data = await query();
  assert.equal(data.count, 1005, 'more than 1000 machines are returned');
  assert.equal(data.selectedPolygon, '');
  assert.ok(data.machines.every((item) => item.franchiseeId === M));
  assert.equal((await query(M, { polygon: 'Катки' })).count, 1005, 'stale polygon is ignored when the franchise has none');
  assert.deepEqual((await query(S)).machines.map((item) => item.displayNumber), ['2001']);
  assert.deepEqual((await query(A)).machines.map((item) => item.displayNumber), ['3001'], 'missing polygon folder is supported');
  assert.deepEqual((await query(M, { priority: 'high', state: 'nrp' })).machines.map((item) => item.displayNumber), ['4001']);
  assert.equal((await query(M, { state: 'nrp' })).count, 0, 'All still applies the 24-hour offline threshold');
  const markers = await query(M, { state: 'vobler' });
  assert.deepEqual(markers.machines.map((item) => item.displayNumber), ['1']);
  assert.equal(markers.selectedPolygon, '');
  const polygon = path.join(dir, 'msk/polygons/Зона.geojson');
  fs.writeFileSync(polygon, JSON.stringify({ type: 'Feature', properties: {},
    geometry: { type: 'Polygon', coordinates: [[[37, 55], [38, 55], [38, 56], [37, 56], [37, 55]]] } }));
  data = await query();
  assert.equal(data.count, 2, 'adding a polygon changes the cached map scope immediately');
  assert.equal(data.selectedPolygon, 'Зона.geojson', 'use an actual polygon when there is no Катки/Корецкий');
  await query(M, { polygon: 'Несуществующий' }, 404);
  fs.unlinkSync(polygon);
  assert.equal((await query()).count, 1005, 'deleting the last polygon restores full-franchise scope');
});
