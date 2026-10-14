process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const priority = require('../services/vendingPriority');
const { parseCsvText, buildCsv } = require('../services/csvService');
const { mapVendingsRows } = require('../services/vendingsIndexService');
const { parseVendingsForPolygonStats } = require('../services/polygonStatsService');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
const now = new Date('2026-10-13T12:00:00Z');
const since = (hours) => new Date(now.getTime() - hours * 3600000).toISOString();

test('strict 3/24-hour boundaries, aliases and unknown/future durations', () => {
  for (const [selected, hours] of [['high', 3], ['medium', 3], ['low', 24], ['minor', 24], ['all', 24]]) {
    assert.equal(priority.offlineThresholdHours(selected), hours);
    const item = { status: 'not_responding', offlineSince: since(hours) };
    assert.equal(priority.exceedsOfflineThreshold(item, selected, now), false);
    item.offlineSince = new Date(now.getTime() - hours * 3600000 - 1).toISOString();
    assert.equal(priority.exceedsOfflineThreshold(item, selected, now), true);
  }
  for (const value of [null, undefined, '', '25', NaN]) {
    assert.equal(priority.exceedsOfflineThreshold({ status: 'not_responding', offlineHours: value }, 'all', now), false);
  }
  assert.equal(priority.offlineDurationHours({ status: 'not_responding', offlineSince: since(-1), offlineHours: 25 }, now), null);
  assert.equal(priority.normalizePriority(' Средний '), 'medium');
  assert.equal(priority.normalizePriority('Незначительный'), 'minor');
  assert.equal(priority.normalizePriority('insignificant'), 'minor');
  assert.throws(() => priority.readPriorityFilter('unexpected'), { status: 400 });
});

test('priority and real offline timestamp are parsed by header in both vending readers', (t) => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.priority-parser-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const header of ['priority', 'location_priority', 'Приоритет']) {
    const csv = buildCsv(['offline_since', header, 'franchisee_id', 'display_number', 'status', 'updated_at'],
      [[since(4), 'Высокий', M, '1', 'not_responding', since(80)]], { delimiter: ',' });
    const indexed = mapVendingsRows(parseCsvText(csv), { now })[0];
    const file = path.join(dir, header + '.csv');
    fs.writeFileSync(file, csv);
    const polygon = parseVendingsForPolygonStats(file, { now })[0];
    for (const item of [indexed, polygon]) {
      assert.equal(item.priority, 'high');
      assert.equal(item.offlineSince, since(4));
    }
  }
  const [unknown] = mapVendingsRows(parseCsvText('display_number,status,updated_at,priority\n1,not_responding,2020-01-01,low'), { now });
  assert.equal(unknown.offlineHours, null, 'updated_at is not disconnection time');
  const csv = buildCsv(['display_number', 'status', 'priority', 'disconnections'],
    [['1', 'not_responding', 'medium', JSON.stringify([{ disconnection_time: since(4) }])]], { delimiter: ',' });
  assert.equal(mapVendingsRows(parseCsvText(csv), { now })[0].offlineSince, since(4));
});

test('public map filters franchises/priorities, includes NRP records and respects exact thresholds/cache', async (t) => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.map-priority-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'msk/polygons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'msk/polygons/Катки.geojson'), JSON.stringify({
    type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[37, 55], [38, 55], [38, 56], [37, 56], [37, 55]]] }
  }));
  const columns = ['display_number', 'franchisee_id', 'priority', 'status', 'offline_since', 'location_latitude', 'location_longitude', 'cells_total', 'free_cells_count'];
  const row = (number, selected, hours, extra = {}) => ({
    display_number: number, franchisee_id: M, priority: selected, status: 'not_responding',
    offline_since: hours === null ? '' : since(hours), location_latitude: '55.5', location_longitude: '37.5',
    cells_total: '8', free_cells_count: '4', ...extra
  });
  fs.writeFileSync(path.join(dir, 'vendings.csv'), buildCsv(columns, [
    row('101', 'Высокий', 4), row('102', 'medium', 4), row('103', 'low', 4), row('104', 'minor', 4),
    row('105', 'high', 25), row('106', 'medium', 25), row('107', 'low', 25), row('108', 'insignificant', 25),
    row('109', 'high', 3), row('110', 'high', 3 + 1 / 3600000), row('111', 'low', 24),
    row('112', 'low', 24 + 1 / 3600000), row('113', 'unknown', 25), row('114', 'high', null),
    row('115', 'high', -1), row('116', 'high', 25, { franchisee_id: S }),
    row('117', 'high', null, { status: 'ok', free_cells_count: '8' }),
    row('118', 'low', null, { status: 'ok', free_cells_count: '0' }),
    row('119', 'high', null, { status: 'ok', cells_total: '', free_cells_count: '' })
  ], { delimiter: ',' }));
  const nrpPath = require.resolve('../services/nrpRepository');
  const routePath = require.resolve('../routes/polygonStats');
  const oldNrp = require.cache[nrpPath];
  const oldRoute = require.cache[routePath];
  require.cache[nrpPath] = { id: nrpPath, filename: nrpPath, loaded: true,
    exports: { listActiveRecords: async () => [{ city: M, displayNumber: '101' }, { city: M, displayNumber: '105' }] } };
  delete require.cache[routePath];
  const app = express();
  app.locals.polygonStatsDataDir = dir;
  app.locals.polygonStatsNow = now;
  app.locals.reportFormSubmissionsPath = path.join(dir, 'submissions.json');
  app.use('/api/polygon-stats', require('../routes/polygonStats'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (oldNrp) require.cache[nrpPath] = oldNrp; else delete require.cache[nrpPath];
    if (oldRoute) require.cache[routePath] = oldRoute; else delete require.cache[routePath];
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function request(selected, state = 'nrp') {
    const response = await fetch(base + '/api/polygon-stats/public-map?' + new URLSearchParams({ city: M, priority: selected, state }));
    const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    return data;
  }
  const numbers = (data) => data.machines.map((item) => item.displayNumber);
  assert.deepEqual(numbers(await request('high')), ['101', '105', '110']);
  assert.deepEqual(numbers(await request('medium')), ['102', '106']);
  assert.deepEqual(numbers(await request('low')), ['107', '112']);
  assert.deepEqual(numbers(await request('minor')), ['108']);
  const all = await request('all');
  assert.deepEqual(numbers(all), ['105', '106', '107', '108', '112', '113']);
  assert.equal(all.offlineThresholdHours, 24);
  assert.equal(all.machines.find((item) => item.displayNumber === '105').inNrp, true);
  assert.ok(all.machines.every((item) => item.franchiseeId === M));
  assert.deepEqual(numbers(await request('high', 'offline')), ['110']);
  assert.deepEqual(numbers(await request('high', 'empty')), ['117']);
  assert.deepEqual(numbers(await request('low', 'full')), ['118']);
  assert.deepEqual(numbers(await request('high', 'partial')), []);
  assert.deepEqual(numbers(await request('high', 'all')), ['101', '105', '110', '117', '119']);
  assert.equal((await request('high')).cache.hit, true);
  assert.deepEqual(numbers(await request('all')), numbers(all));
  const invalid = await fetch(base + '/api/polygon-stats/public-map?priority=bad');
  assert.equal(invalid.status, 400);
  const named = await fetch(base + '/api/polygon-stats/public-map?' + new URLSearchParams({ city: 'Бери Заряд МСК!', priority: 'all' }));
  assert.equal(named.status, 400, 'franchise name is not an ID');
  const markerCsv = 'Широта,Долгота,Описание,Подпись\n55.5,37.5,Высокий,101\n55.5,37.5,Низкий,107\n55.5,37.5,Другая франшиза,116\n55.5,37.5,Нет в vending,999\n';
  fs.writeFileSync(path.join(dir, 'vobler.csv'), markerCsv);
  assert.deepEqual(numbers(await request('high', 'vobler')), ['101']);
  assert.deepEqual(numbers(await request('low', 'vobler')), ['107']);
  assert.deepEqual(numbers(await request('all', 'vobler')), ['101', '107']);
  assert.equal(fs.readFileSync(path.join(dir, 'vobler.csv'), 'utf8'), markerCsv, 'priority filtering must not delete other priorities from task CSV');
});

test('frontend waits for priority, reveals states, sends franchise UUID and changes 3/24-hour labels', async () => {
  class Element {
    constructor(value = '') { this.value = value; this.hidden = false; this.disabled = false; this.listeners = {}; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    set innerHTML(value) {
      this.html = value;
      const options = [...value.matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)];
      if (options.length) this.value = (options.find((item) => item[2]) || options[0])[1];
    }
    get innerHTML() { return this.html || ''; }
    get selectedOptions() { return [{ textContent: this.value }]; }
  }
  const ids = ['City', 'Polygon', 'Priority', 'State', 'StateField', 'Refresh', 'PriorityHint', 'OfflineLegend', 'Status', 'Count', ''];
  const elements = Object.fromEntries(ids.map((id) => ['publicPolygonMap' + id, new Element()]));
  elements.publicPolygonMapState.value = 'nrp';
  const calls = [];
  let noPolygons = false;
  const sandbox = {
    URLSearchParams, console, document: { readyState: 'complete', getElementById: (id) => elements[id] },
    window: { Franchisees: { label: (id) => id === M ? 'Бери Заряд МСК!' : 'Франшиза' },
      apiClient: { json: async (url) => {
        calls.push(url);
        if (url.includes('marker-layers')) return { layers: [] };
        if (url.includes('/polygons')) return { cities: [S, M], polygons: noPolygons ? [] : ['Катки.geojson'] };
        return { count: 0, machines: [], mapInfo: {}, city: M };
      } } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/polygon-stats-map.js'), 'utf8'), sandbox);
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await settle();
  assert.equal(calls.some((url) => url.includes('/public-map?')), false);
  assert.equal(elements.publicPolygonMapStateField.hidden, true);
  assert.equal(elements.publicPolygonMapRefresh.disabled, true);
  assert.equal(elements.publicPolygonMapCity.value, M);
  assert.ok(elements.publicPolygonMapCity.innerHTML.includes('value="' + M + '" selected>Бери Заряд МСК!'));
  elements.publicPolygonMapPriority.value = 'high';
  await elements.publicPolygonMapPriority.listeners.change();
  await settle();
  assert.equal(elements.publicPolygonMapStateField.hidden, false);
  assert.equal(elements.publicPolygonMapRefresh.disabled, false);
  assert.ok(elements.publicPolygonMapState.innerHTML.includes('НРП &gt; 3ч'));
  let query = new URL(calls.findLast((url) => url.includes('/public-map?')), 'http://local').searchParams;
  assert.equal(query.get('city'), M);
  assert.equal(query.get('priority'), 'high');
  assert.equal(query.get('state'), 'nrp');
  elements.publicPolygonMapPriority.value = 'all';
  await elements.publicPolygonMapPriority.listeners.change();
  await settle();
  assert.ok(elements.publicPolygonMapState.innerHTML.includes('НРП &gt; 24ч'));
  query = new URL(calls.findLast((url) => url.includes('/public-map?')), 'http://local').searchParams;
  assert.equal(query.get('priority'), 'all');
  noPolygons = true;
  await elements.publicPolygonMapCity.listeners.change();
  await settle();
  assert.equal(elements.publicPolygonMapPolygon.disabled, true);
  assert.equal(elements.publicPolygonMapPolygon.value, '');
  assert.ok(elements.publicPolygonMapPolygon.innerHTML.includes('Все аппараты франшизы'));
  query = new URL(calls.findLast((url) => url.includes('/public-map?')), 'http://local').searchParams;
  assert.equal(query.has('polygon'), false);

});
