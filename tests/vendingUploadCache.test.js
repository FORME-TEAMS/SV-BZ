process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const express = require('express');
const { buildCsv } = require('../services/csvService');
const { pickLatestVendingsFile } = require('../services/vendingsFileService');
const { getVendingsIndex } = require('../services/vendingsIndexService');
const prep = require('../services/vendingsPreparedService');
const access = require('../config/accessRoutes');
const M = '76663cd1-710b-490f-aabc-997660fee3f7', S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.vending-cache-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function csv(number, franchise = M, count = 1) {
  return buildCsv(['display_number', 'franchisee_id', 'status', 'priority', 'location_name', 'latitude', 'longitude', 'offline_since', 'offline_hours'],
    Array.from({ length: count }, (_, index) => [String(Number(number) + index), franchise, 'ok', 'high', 'Точка', '55.5', '37.5', '', '']),
    { delimiter: ',' });
}
test('canonical file takes precedence, concurrent preparation shares one worker and durable cache survives a process restart', async (t) => {
  const dir = temporary(t);
  fs.writeFileSync(path.join(dir, 'vendings (99).csv'), csv(99));
  assert.equal(pickLatestVendingsFile(dir).name, 'vendings (99).csv');
  fs.writeFileSync(path.join(dir, 'vending.csv'), csv(1, M, 10000));
  assert.equal(pickLatestVendingsFile(dir).name, 'vending.csv');
  const previous = prep.diagnostics().builds;
  let ticks = 0; const timer = setInterval(() => ticks++, 1);
  const results = await Promise.all(Array.from({ length: 8 }, () => prep.ensurePreparedVendings(dir)));
  clearInterval(timer);
  assert.equal(prep.diagnostics().builds - previous, 1);
  assert.ok(ticks > 0, 'CSV preparation does not block the main event loop');
  assert.equal(results[0].rows, 10000);
  assert.equal(getVendingsIndex(dir, { franchiseeId: M }).rows.length, 10000);
  assert.equal(getVendingsIndex(dir, { franchiseeId: S }).rows.length, 0);
  assert.equal((await prep.ensurePreparedVendings(dir)).cacheHit, true);
  const script = "require('./services/vendingsPreparedService').ensurePreparedVendings(process.argv[1]).then(x=>console.log(JSON.stringify({hit:x.cacheHit,rows:x.rows})))";
  const stdout = await new Promise((resolve, reject) => execFile(process.execPath, ['-e', script, dir], { cwd: path.resolve(__dirname, '..') },
    (error, out) => error ? reject(error) : resolve(out)));
  assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1)), { hit: true, rows: 10000 });
});

test('anonymous upload replaces only the canonical file and invalidates map responses immediately', async (t) => {
  const dir = temporary(t);
  fs.writeFileSync(path.join(dir, 'vendings (99).csv'), csv(99));
  const nrpPath = require.resolve('../services/nrpRepository'), routePath = require.resolve('../routes/polygonStats');
  let nrpReads = 0;
  const previous = new Map([nrpPath, routePath].map(file => [file, require.cache[file]]));
  require.cache[nrpPath] = { id: nrpPath, filename: nrpPath, loaded: true, exports: { listActiveRecords: async () => { nrpReads++; return []; } } };
  delete require.cache[routePath];
  const app = express(); app.locals.polygonStatsDataDir = dir;
  app.use('/api/public/vending', require('../routes/vendingUpload'));
  app.use('/api/polygon-stats', require('../routes/polygonStats'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const [file, original] of previous) { if (original) require.cache[file] = original; else delete require.cache[file]; }
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function map(city = M) {
    const response = await fetch(base + '/api/polygon-stats/public-map?' + new URLSearchParams({ city, state: 'all', priority: 'all' }));
    assert.equal(response.status, 200);
    return response.json();
  }
  async function upload(contents, name = 'other-export.csv') {
    const form = new FormData(); form.append('file', new Blob([contents], { type: 'text/csv' }), name);
    return fetch(base + '/api/public/vending/upload', { method: 'POST', body: form });
  }
  const concurrent = await Promise.all(Array.from({ length: 8 }, () => map()));
  const before = concurrent[0];
  assert.equal(nrpReads, 1, 'concurrent identical map requests share preparation and NRP lookup');
  assert.deepEqual(before.machines.map(item => item.displayNumber), ['99']);
  assert.equal((await map()).cache.hit, true);
  let response = await upload(csv(1));
  assert.equal(response.status, 200);
  const uploaded = await response.json();
  assert.equal(uploaded.file, 'vending.csv'); assert.equal(uploaded.ready, true);
  assert.equal(fs.readFileSync(path.join(dir, 'vending.csv'), 'utf8'), csv(1));
  const after = await map();
  assert.deepEqual(after.machines.map(item => item.displayNumber), ['1']);
  assert.equal(after.cache.hit, false);
  assert.notEqual(after.sourceVersion, before.sourceVersion);
  assert.equal((await map()).cache.hit, true);
  assert.equal((await map(S)).count, 0);
  assert.equal((await upload('a,b\n1,2')).status, 400);
  assert.equal(fs.readFileSync(path.join(dir, 'vending.csv'), 'utf8'), csv(1), 'bad upload leaves current file intact');
  assert.equal((await upload(csv(3), '../../wrong.txt')).status, 400);
  assert.equal((await upload(csv(2))).status, 200);
  assert.deepEqual((await map()).machines.map(item => item.displayNumber), ['2']);
  assert.ok(!fs.readdirSync(dir).some(name => /^\.vending-upload-[a-f0-9-]{36}\.csv$/.test(name)));
  const status = await (await fetch(base + '/api/public/vending/status')).json();
  assert.equal(status.file, 'vending.csv'); assert.equal(status.available, true);
  assert.equal(access.isPublicPageAsset('/vending-upload'), true);
  assert.equal(access.isPublicApiPath('/api/public/vending/upload'), true);
  assert.equal(access.isActionAuthBypassPath('/api/public/vending/upload'), true);
});

test('map renders clickable balloons on first click while still yielding between batches', async () => {
  const vm = require('vm');
  const source = fs.readFileSync(path.join(__dirname, '../public/polygon-stats-map.js'), 'utf8');
  const counter = { textContent: '' }, element = {};
  let additions = 0, balloons = 0, yields = 0;
  const allMarks = [];
  const context = {
    publicMap: null, publicClusterer: null, requestSequence: 1,
    byId: id => id === 'publicPolygonMapCount' ? counter : element,
    fmt: value => String(value), balloon: () => { balloons++; return 'details'; },
    stateText: () => 'ok', mapTone: () => 'blue',
    setTimeout: fn => { yields++; setImmediate(fn); },
    ymaps: {
      ready: fn => fn(),
      Map: class { constructor() { this.geoObjects = { add: () => additions++, remove() {} }; } setBounds() {} },
      Placemark: class {
        constructor(_coords, properties) {
          this.properties = { get: key => properties[key], set: (key, value) => { properties[key] = value; } };
          // Yandex does not open a contentless balloon, so balloonopen cannot
          // be used to provide its first content.
          this.balloon = { open: () => { this.openedContent = properties.balloonContent; }, isOpen: () => Boolean(this.openedContent) };
          this.geometry = { getCoordinates: () => _coords, setCoordinates: value => { _coords = value; } };
          this.options = { set() {} };
          this.events = { add: (_event, fn) => { this.click = fn; } }; allMarks.push(this);
        }
      },
      Clusterer: class { add(marks) { this.marks = (this.marks || []).concat(marks); } remove(marks) { this.marks = this.marks.filter(mark => !marks.includes(mark)); } },
      util: { bounds: { fromPoints: points => points } }
    }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('  const markerEntries ='), source.indexOf('  async function loadMap(')), context);
  const machines = Array.from({ length: 601 }, (_, i) => ({ displayNumber: String(i), lat: 55.5, lon: 37.5 }));
  await context.renderMap(machines, 1);
  assert.equal(allMarks.length, 601); assert.equal(yields, 3); assert.equal(additions, 1);
  assert.equal(balloons, 0, 'balloon HTML is lazy');
  assert.equal(allMarks[0].properties.get('balloonContent'), undefined);
  allMarks[0].click(); assert.equal(allMarks[0].openedContent, 'details');
  allMarks[0].click(); assert.equal(allMarks[0].openedContent, 'details');
  assert.equal(balloons, 2);
  await context.renderMap(machines.slice(0, 300), 1);
  assert.equal(allMarks.length, 601, 'filter changes reuse existing marks');
  await context.renderMap(machines, 1);
  assert.equal(allMarks.length, 601);
  const changed = { ...machines[0], lat: 56 };
  await context.renderMap([changed], 1);
  assert.equal(allMarks[0].geometry.getCoordinates()[0], 56);
  allMarks[0].click(); assert.equal(allMarks[0].openedContent, 'details');
  const oldRequest = context.renderMap(machines, 1);
  context.requestSequence = 2;
  await oldRequest;
  assert.equal(additions, 1, 'cancelled render cannot replace a newer map');
});

test('open map reloads on a source change and avoids overlapping/background checks', async () => {
  const vm = require('vm');
  const source = fs.readFileSync(path.join(__dirname, '../public/polygon-stats-map.js'), 'utf8');
  let reloads = 0, reads = 0;
  const context = {
    loadedSourceVersion: 'old', checkingSourceVersion: false, lastMapLoadedAt: Date.now(), document: { hidden: false },
    byId: () => ({ value: 'all' }),
    apiJson: async () => { reads++; return { version: 'new' }; },
    loadMap: async () => { reloads++; context.loadedSourceVersion = 'new'; }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('  async function checkVendingVersion('), source.indexOf("  if (typeof setInterval === 'function')")), context);
  await Promise.all([context.checkVendingVersion(), context.checkVendingVersion()]);
  assert.equal(reads, 1); assert.equal(reloads, 1);
  await context.checkVendingVersion();
  assert.equal(reloads, 1);
  context.lastMapLoadedAt = Date.now() - 61000;
  await context.checkVendingVersion(); assert.equal(reloads, 2, 'time and NRP changes refresh without replacing vending');
  context.document.hidden = true;
  await context.checkVendingVersion();
  assert.equal(reads, 3, 'hidden tab must not poll the server');
});
