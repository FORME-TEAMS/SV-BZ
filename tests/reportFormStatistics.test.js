const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { statisticsRange, statisticsFromRows, buildStatistics } = require('../services/reportFormStatistics');

test('Moscow midnight, inclusive dates, missing days and hostile category names are counted consistently', () => {
  const range = statisticsRange('2026-10-18', '2026-10-20');
  const data = statisticsFromRows([
    { createdAt: '2026-10-17T20:59:59Z', category: 'NRP' },
    { createdAt: '2026-10-17T21:00:00Z', category: 'NRP' },
    { createdAt: '2026-10-18T20:59:59Z', category: 'NRP' },
    { createdAt: '2026-10-18T21:00:00Z', category: '__proto__' },
    { createdAt: '2026-10-20T21:00:00Z', category: 'NRP' },
    { createdAt: 'invalid', category: 'NRP' }
  ], range);
  assert.equal(data.total, 3);
  assert.deepEqual(data.days.map(row => row.total), [2, 1, 0]);
  assert.deepEqual(data.categories, [{ name: 'NRP', total: 2 }, { name: '__proto__', total: 1 }]);
  assert.equal(data.days[2].date, '2026-10-20');
  assert.deepEqual(buildStatistics([], range).days.map(row => row.total), [0, 0, 0]);
});
test('period defaults to 30 Moscow days and rejects invalid, reversed or oversized ranges', () => {
  const data = statisticsRange('', '', Date.parse('2026-10-18T22:00:00Z'));
  assert.equal(data.to, '2026-10-19'); assert.equal(data.end - data.start, 29);
  for (const pair of [['2026-02-30','2026-03-01'], ['2026-10-20','2026-10-19'], ['2025-01-01','2026-10-19']]) assert.throws(() => statisticsRange(...pair), error => error.status === 400);
  assert.equal(statisticsRange('2026-01-01', '2027-01-01').end - statisticsRange('2026-01-01', '2027-01-01').start, 365);
});

test('statistics API applies scope and filters before aggregation, never pagination, in JSON and DB modes', async t => {
  const root = fs.mkdtempSync(path.join(__dirname, '.statistics-')), previous = process.cwd();
  const db = require('../services/reportFormDb');
  const originals = { isReady: db.isReady, submissionStatistics: db.submissionStatistics };
  let ready = false, observed;
  db.isReady = async () => ready;
  db.submissionStatistics = async (filters, range) => { observed = filters; return buildStatistics([{ day: range.start, category: 'DB', count: 27 }], range); };
  process.chdir(root); fs.mkdirSync('data');
  const rows = [
    ...Array.from({ length: 25 }, (_, index) => ({ id: index + 1, city: 'Москва', createdAt: '2026-10-18T22:00:00Z', category: 'NRP', machineNumber: 'M', status: 'new' })),
    { id: 26, city: 'Санкт-Петербург', createdAt: '2026-10-18T22:00:00Z', category: 'Секрет', status: 'new' },
    { id: 27, city: 'Москва', createdAt: '2026-10-18T22:00:00Z', category: 'Удалено', deletedAt: '2026-10-19T12:00:00Z' },
    { id: 28, city: 'Москва', createdAt: '2026-10-18T22:00:00Z', category: 'Воблеры', status: 'done' }
  ];
  fs.writeFileSync('data/report_form_submissions.json', JSON.stringify(rows));
  const routePath = require.resolve('../routes/reportForm'); delete require.cache[routePath];
  const app = express(); app.use((req, _res, next) => { req.authUser = { role: 'manager', cityScope: ['76663cd1-710b-490f-aabc-997660fee3f7'] }; next(); }); app.use('/api', require(routePath));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); process.chdir(previous); Object.assign(db, originals); delete require.cache[routePath]; fs.rmSync(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}/api/report-form/statistics?from=2026-10-18&to=2026-10-20`;
  let response = await fetch(base + '&limit=1&offset=24'); let data = await response.json();
  assert.equal(response.status, 200); assert.equal(data.total, 26); assert.deepEqual(data.days.map(row => row.total), [0,26,0]);
  assert.ok(!JSON.stringify(data).includes('Секрет')); assert.ok(!JSON.stringify(data).includes('machineNumber')); assert.match(response.headers.get('cache-control'), /no-store/);
  data = await (await fetch(base + '&category=NRP&status=new')).json(); assert.equal(data.total, 25);
  data = await (await fetch(base + '&includeDeleted=deleted')).json(); assert.equal(data.total, 1);
  data = await (await fetch(base + '&includeDeleted=all')).json(); assert.equal(data.total, 27);
  assert.equal((await fetch(base + '&city=' + encodeURIComponent('Санкт-Петербург'))).status, 403);
  assert.equal((await fetch(base + '&from=bad')).status, 400);
  ready = true;
  data = await (await fetch(base + '&category=DB&status=done&includeDeleted=all&limit=1')).json();
  assert.equal(data.total, 27); assert.equal(observed.limit, undefined); assert.equal(observed.offset, undefined);
  assert.deepEqual(observed.cityScope, ['Москва']); assert.equal(observed.category,'DB'); assert.equal(observed.status,'done'); assert.equal(observed.includeDeleted,'all');
});

test('new HTML and API use the reportForms permission, not public route exemptions', () => {
  const access = require('../config/accessRoutes');
  for (const route of ['/report-form-statistics','/report-form-statistics.html','/api/report-form/statistics']) assert.equal(access.moduleForPath(route), 'reportForms');
  assert.equal(access.isPublicApiPath('/api/report-form/statistics'), false);
  assert.equal(access.isPublicPageAsset('/report-form-statistics.html'), false);
});

test('changing filters rejects stale results; failures hide old numbers and disable CSV', async () => {
  const vm = require('node:vm'), elements = new Map(), requests = [];
  function element(id) {
    if (!elements.has(id)) elements.set(id, { value: '', innerHTML: '', textContent: '', hidden: false, disabled: false, attributes: {}, handlers: {}, setAttribute(key,value) { this.attributes[key] = value; }, addEventListener(event,handler) { this.handlers[event] = handler; } });
    return elements.get(id);
  }
  element('period').value = '30';
  element('includeDeleted').value = 'active';
  const context = { document: { getElementById: element }, URLSearchParams, AbortController, Date, setTimeout, console, window: { ReportFormApi: { requestJson(url) {
    if (url.endsWith('/cities')) return Promise.resolve({ ok: true, data: { cities: [] } });
    return new Promise(resolve => requests.push({ url, resolve }));
  } } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/report-form-statistics.js'), 'utf8'), context);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  element('period').value = '7'; element('period').handlers.change();
  assert.equal(requests.length, 2);
  const data = statisticsFromRows([{ createdAt: '2026-10-18T22:00:00Z', category: '<script>bad</script>' }], statisticsRange('2026-10-19','2026-10-19'));
  requests[1].resolve({ ok: true, data }); await flush();
  assert.equal(element('statsResults').hidden, false); assert.equal(element('exportStats').disabled, false);
  assert.ok(element('chartLegend').innerHTML.includes('&lt;script&gt;')); assert.ok(!element('statisticsTable').innerHTML.includes('<script>'));
  const rendered = element('statisticsTable').innerHTML;
  requests[0].resolve({ ok: true, data: statisticsFromRows([], statisticsRange('2026-10-18','2026-10-20')) }); await flush();
  assert.equal(element('statisticsTable').innerHTML, rendered);
  element('statisticsFilters').handlers.submit({ preventDefault() {} });
  requests[2].resolve({ ok: false, status: 503, data: { error: 'Сбой' } }); await flush();
  assert.equal(element('statsResults').hidden, true); assert.equal(element('exportStats').disabled, true); assert.match(element('statsMessage').textContent, /Сбой/);
});
