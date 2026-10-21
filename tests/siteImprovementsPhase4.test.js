process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), fss = require('node:fs'), path = require('node:path'), os = require('node:os'), vm = require('node:vm');
const express = require('express');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
async function temporary(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'site-phase4-')); t.after(() => fs.rm(root, { recursive: true, force: true })); return root; }
const csv = (number, rows = '') => `display_number,franchisee_id,status,latitude,longitude\n${number},${M},ok,55,37\n${rows}`;
const source = file => fss.readFileSync(path.join(__dirname, '../public', file), 'utf8');

test('schedule accepts only the last selected filters, including stale errors and button state', async () => {
  const requests = [], rendered = [], nodes = new Map();
  const node = id => { if (!nodes.has(id)) nodes.set(id, { value: id === 'scheduleCity' ? M : id === 'scheduleRole' ? 'engineer' : '2026-10-16', classList: { add() {}, remove() {} } }); return nodes.get(id); };
  const context = { scheduleRequestSequence: 0, scheduleController: null, AbortController, URLSearchParams, state: {}, document: { getElementById: node },
    todayIso: () => '2026-10-16', mondayOf: () => '2026-10-12', daysUntilWeekEnd: () => 3, writeScheduleStateToUrl() {}, updateSourceStatus() {}, setMobileState() {}, setScheduleSkeletonVisible() {},
    apiJson: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })), renderData: () => rendered.push(context.state.data.marker), UiFeedback: { showApiError() { throw Error('stale error shown'); } } };
  vm.createContext(context); const text = source('schedule.js'); vm.runInContext(text.slice(text.indexOf('async function loadSchedule()'), text.indexOf('function collectOverlapZones(')), context);
  const first = context.loadSchedule(); node('scheduleCity').value = 'other'; const second = context.loadSchedule();
  assert.equal(requests[0].options.signal.aborted, true);
  requests[0].reject(Error('old request')); await first; assert.equal(node('scheduleSourceRefresh').disabled, true);
  requests[1].resolve({ dates: [], performers: [], stats: {}, marker: 'latest' }); await second; assert.deepEqual(rendered, ['latest']); assert.equal(node('scheduleSourceRefresh').disabled, false);
});

test('report list does not lose changed filters while an earlier response is pending', async () => {
  const requests = [], nodes = new Map(), table = { innerHTML: '', querySelectorAll: () => [] };
  const get = id => { if (!nodes.has(id)) nodes.set(id, { value: '', hidden: false }); return nodes.get(id); };
  const context = { rowsRequestSequence: 0, rowsController: null, AbortController, URLSearchParams, isLoadingRows: false, currentPage: 1,
    document: { getElementById: get }, t: table, cat: { value: '' }, from: { value: '' }, to: { value: '' }, q: { value: 'first' }, window: {},
    ReportFormApi: { requestJson: (url, options) => new Promise(resolve => requests.push({ url, options, resolve })) },
    setRowsLoadingState: loading => { context.isLoadingRows = loading; }, writeStateToUrl() {}, renderCityScopeInfo() {}, renderCityStatsInfo() {}, renderCategoryStats() {}, esc: text => text,
    showToast() { throw Error('unexpected error'); } };
  vm.createContext(context); const text = source('report-form-admin.js'); vm.runInContext(text.slice(text.indexOf('async function loadRows()'), text.indexOf('async function updateSubmissionStatus(')), context);
  const first = context.loadRows(); context.q.value = 'second'; const second = context.loadRows(); assert.equal(requests.length, 2); assert.match(requests[1].url, /q=second/);
  requests[1].resolve({ ok: true, data: { items: [], total: 0 } }); await second;
  const rendered = table.innerHTML; requests[0].resolve({ ok: false, status: 500, data: { error: 'old error' } }); await first;
  assert.equal(table.innerHTML, rendered); assert.equal(context.isLoadingRows, false);
});

test('vending preview leaves the source unchanged, detects quality issues and refuses stale confirmation', async t => {
  const root = await temporary(t), imports = require('../services/vendingImportService'), file = path.join(root, 'incoming.csv');
  await fs.writeFile(path.join(root, 'vending.csv'), csv(1));
  await fs.writeFile(file, csv(2, `2,${M},ok,55,37\n3,11111111-1111-1111-1111-111111111111,ok,,\n`));
  const preview = await imports.previewFile(root, file);
  assert.equal(preview.summary.rows, 3); assert.equal(preview.summary.previousRows, 1); assert.equal(preview.summary.deltaRows, 2);
  assert.equal(preview.summary.coordinatesMissing, 1); assert.equal(preview.summary.duplicateStations, 1); assert.equal(preview.summary.unknownFranchiseeCount, 1);
  assert.equal(await fs.readFile(path.join(root, 'vending.csv'), 'utf8'), csv(1));
  await fs.writeFile(path.join(root, 'vending.csv'), csv(9));
  await assert.rejects(imports.commitPreview(root, preview.token), error => error.status === 409);
  assert.equal(await fs.readFile(path.join(root, 'vending.csv'), 'utf8'), csv(9));
});

test('public preview/confirm/rollback API uses one canonical file and keeps the previous version', async t => {
  const root = await temporary(t); await fs.writeFile(path.join(root, 'vending.csv'), csv(1));
  const originalRemove = fs.rm; fs.rm = async (file, ...args) => { if (/^\.vending-upload-/.test(path.basename(String(file)))) await new Promise(resolve => setTimeout(resolve, 60)); return originalRemove(file, ...args); };
  t.after(() => { fs.rm = originalRemove; });
  const app = express(); app.locals.vendingsDataDir = root; app.use('/api/public/vending', require('../routes/vendingUpload')); const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }); const base = 'http://127.0.0.1:' + server.address().port + '/api/public/vending';
  const form = new FormData(); form.append('file', new Blob([csv(2)]), 'new.csv');
  const preview = await (await fetch(base + '/preview', { method: 'POST', body: form })).json(); assert.equal(preview.success, true);
  assert.equal((await fs.readdir(root)).some(name => name.startsWith('.vending-upload-')), false, 'acknowledgement waits for temporary cleanup');
  assert.match(await fs.readFile(path.join(root, 'vending.csv'), 'utf8'), /\n1,/);
  const send = async (url, body) => { const response = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, data: await response.json() }; };
  const check=()=>fetch(base+'/confirmation/'+preview.preview.token).then(response=>response.json());
  assert.equal((await check()).applied,false);
  assert.equal((await send('/commit', { token: preview.preview.token })).data.success, true);
  const confirmed=await check();assert.equal(confirmed.applied,true);assert.equal(confirmed.rows,1);assert.equal(confirmed.checksum,confirmed.current.checksum);
  assert.equal((await send('/commit', { token: preview.preview.token })).data.alreadyApplied,true,'repeated confirmation is safe after lost acknowledgement');
  assert.match(await fs.readFile(path.join(root, 'vending.csv'), 'utf8'), /\n2,/);
  const history = await (await fetch(base + '/history')).json(); assert.equal(history.items.length, 1);
  assert.equal((await send('/rollback', { token: history.items[0].token, version: 'stale' })).status, 409);
  assert.equal((await send('/rollback', { token: history.items[0].token, version: history.version })).data.success, true);
  assert.match(await fs.readFile(path.join(root, 'vending.csv'), 'utf8'), /\n1,/);
  const reverted=await check();assert.equal(reverted.applied,false);assert.equal(reverted.previouslyApplied,true);
});

test('backup verifies and restores data and photos, rejects damage, traversal and existing destinations', async t => {
  const root = await temporary(t), project = path.join(root, 'project'), backup = path.join(root, 'copy'), restored = path.join(root, 'restored');
  await fs.mkdir(path.join(project, 'data'), { recursive: true }); await fs.mkdir(path.join(project, 'uploads/report-form'), { recursive: true });
  await fs.writeFile(path.join(project, 'data/report.json'), '[{"id":1}]'); await fs.writeFile(path.join(project, 'uploads/report-form/photo.webp'), 'photo');
  const service = require('../services/siteBackup');
  await assert.rejects(service.createBackup({ root: project, destination: backup, env: {} }), /offline/);
  const manifest = await service.createBackup({ root: project, destination: backup, offline: true, env: {} }); assert.equal(manifest.files.length, 2);
  await service.restoreBackup({ source: backup, destination: restored }); assert.equal(await fs.readFile(path.join(restored, 'uploads/report-form/photo.webp'), 'utf8'), 'photo');
  await assert.rejects(service.restoreBackup({ source: backup, destination: restored }), /новый/);
  await fs.writeFile(path.join(backup, 'data/report.json'), 'broken'); await assert.rejects(service.verifyBackup(backup), /Проверка файла/);
  manifest.files[0].path = '../outside'; await fs.writeFile(path.join(backup, 'manifest.json'), JSON.stringify(manifest)); await assert.rejects(service.verifyBackup(backup), /путь/);
});

test('browser telemetry stores only bounded known metrics and produces no user text or addresses', () => {
  const { receive } = require('../services/clientTelemetry'); const res = { status(code) { this.code = code; return this; }, end() {} };
  receive({ ip: 'test', body: { page: 'schedule', metrics: { load_ms: 321, js_errors: 1, email: 'private', arbitrary: 999 }, url: 'private' } }, res); assert.equal(res.code, 204);
  const metrics = require('../services/observability').metricSnapshot().durations;
  assert.equal(metrics['browser.schedule.load_ms'].p50, 321); assert.equal(metrics['browser.schedule.email'], undefined);
  receive({ ip: 'test', body: { page: '/franchise/user/secret', metrics: {} } }, res); assert.equal(res.code, 400);
});

test('async settings writes are atomic, invalidate caches and preserve synchronous compatibility', async t => {
  const root = await temporary(t), settings = require('../services/compensationSettings');
  await settings.saveCompensationSettingsAsync(root, { adjustmentReasons: ['Один'] }); assert.deepEqual((await settings.readCompensationSettingsAsync(root)).adjustmentReasons, ['Один']);
  settings.saveCompensationSettings(root, { adjustmentReasons: ['Два'] }); assert.deepEqual((await settings.readCompensationSettingsAsync(root)).adjustmentReasons, ['Два']);
  assert.deepEqual((await fs.readdir(root)).filter(file => file.endsWith('.tmp')), []);
});

test('file statistics fallback reads and writes in workers without blocking the server event loop', async t => {
  const root = await temporary(t), service = require('../services/polygonStatsService'); let ticks = 0; const timer = setInterval(() => ticks++, 1);
  try { const result = await service.recordPolygonStatsSnapshotAsync({ dataDir: root, historyPath: path.join(root, 'history.json'), snapshot: { snapshotDate: '2026-10-16', capturedAt: new Date().toISOString(), polygons: [{ polygon: '', label: 'Все', stats: { total: 3 } }] } });
    assert.equal(result.storage, 'json'); const view = await service.buildPolygonStatsHistoryViewAsync({ dataDir: root, historyPath: path.join(root, 'history.json') }); assert.equal(view.history[0].stats.total, 3); assert.ok(ticks > 0);
  } finally { clearInterval(timer); }
});

test('map template omits the two navigation links and includes source freshness information', () => {
  const html = source('polygon-stats-map.html'); assert.equal(html.includes('Все карты франшиз</a>'), false); assert.equal(html.includes('Обновить файл vending</a>'), false); assert.match(html, /publicMapFreshness/);
});

test('backup rotation verifies the latest snapshot and removes only older owned backup directories', async t => {
  const root = await temporary(t), project = path.join(root, 'project'), backups = path.join(root, 'backups');
  await fs.mkdir(path.join(project, 'data'), { recursive: true }); await fs.writeFile(path.join(project, 'data/value.json'), '{}'); await fs.mkdir(backups);
  const service = require('../services/siteBackup'), names = ['money-20261014T000000Z-aaaaaaaa', 'money-20261015T000000Z-aaaaaaaa', 'money-20261016T000000Z-aaaaaaaa'];
  for (const name of names) await service.createBackup({ root: project, destination: path.join(backups, name), offline: true, env: {} });
  await fs.mkdir(path.join(backups, 'unrelated')); await service.pruneBackups(backups, 2);
  assert.deepEqual((await fs.readdir(backups)).sort(), [...names.slice(1), 'unrelated'].sort());
  await fs.writeFile(path.join(backups, names[2], 'data/value.json'), 'corrupted');
  await assert.rejects(service.pruneBackups(backups, 2), /Проверка файла/); assert.equal((await fs.readdir(backups)).includes(names[1]), true);
});

test('async salary fallback retains defaults for a damaged legacy file and atomically saves corrections', async t => {
  const root = await temporary(t); await fs.mkdir(path.join(root, 'data')); await fs.writeFile(path.join(root, 'data/salary_settings.json'), '{broken');
  const context = { module: { exports: {} }, __dirname: path.join(root, 'code'), console: { error() {} },
    require(name) { if (name === './db') return { getPool: async () => null, isDevFallbackEnabled: () => true }; if (name === './asyncJsonFile') return require('../services/asyncJsonFile'); return require(name); } };
  vm.createContext(context); vm.runInContext(fss.readFileSync(path.join(__dirname, '../services/salarySettings.js'), 'utf8'), context);
  assert.equal((await context.module.exports.getSalarySettings()).engineeringRate, 600);
  await context.module.exports.updateSalarySettings({ engineeringRate: 900 }); assert.equal((await context.module.exports.getSalarySettings()).engineeringRate, 900);
});

test('vending confirmation distinguishes pre-rename sync failure from post-rename cache failure',async t=>{
  const root=await temporary(t),imports=require('../services/vendingImportService'),prepared=require('../services/vendingsPreparedService'),input=path.join(root,'incoming.csv');
  await fs.writeFile(path.join(root,'vending.csv'),csv(1));await fs.writeFile(input,csv(2));const preview=await imports.previewFile(root,input);
  const open=fs.open,adopt=prepared.adoptPreparedUpload;
  try{
    fs.open=async(file,mode,...args)=>{const handle=await open(file,mode,...args);if(path.basename(String(file)).startsWith('.vending-replace-'))handle.sync=async()=>{throw Object.assign(Error('sync denied'),{code:'EPERM'});};return handle;};
    await assert.rejects(imports.commitPreview(root,preview.token),error=>error.code==='EPERM');assert.equal((await imports.confirmation(root,preview.token)).applied,false);assert.equal(await fs.readFile(path.join(root,'vending.csv'),'utf8'),csv(1));
    fs.open=async(file,mode,...args)=>{const handle=await open(file,mode,...args);if(mode==='r')handle.sync=async()=>{throw Object.assign(Error('read-only sync denied'),{code:'EPERM'});};return handle;};
    prepared.adoptPreparedUpload=async()=>{throw Error('cache unavailable after rename');};
    const result=await imports.commitPreview(root,preview.token);assert.equal(result.cachePending,true);assert.equal((await imports.confirmation(root,preview.token)).applied,true);assert.equal(await fs.readFile(path.join(root,'vending.csv'),'utf8'),csv(2));
  }finally{fs.open=open;prepared.adoptPreparedUpload=adopt;}
});
