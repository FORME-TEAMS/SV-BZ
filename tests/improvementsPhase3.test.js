process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
function temporary(t) {
  const root = fs.mkdtempSync(path.join(__dirname, '.improvements-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('salary cannot consume reserved map capacity; queued deadline expires before a busy worker exits', async () => {
  const workers = [];
  class FakeWorker extends EventEmitter { constructor(file) { super(); this.file = file; workers.push(this); } terminate() { this.emit('exit', 1); } }
  const { createBackgroundQueue } = require('../services/backgroundQueue');
  const queue = createBackgroundQueue({ limit: 2, waitMs: 40, runMs: 2000, WorkerClass: FakeWorker });
  const salary = queue.run('/salaryWorker.js', {}), salary2 = queue.run('/salaryWorker.js', {});
  const expired = assert.rejects(salary2, error => error.status === 503 && /ожидания/.test(error.message));
  assert.equal(workers.length, 1);
  const map = queue.run('/taskDataWorker.js', {}); assert.equal(workers.length, 2);
  await expired; assert.equal(queue.stats().queued, 0); assert.equal(queue.stats().active, 2);
  for (const worker of workers) { worker.emit('message', { result: worker.file }); worker.emit('exit', 0); }
  await Promise.all([salary, map]); assert.equal(queue.stats().active, 0);
});

test('legacy photo references backfill includes survey and soft-deleted reports; cleanup then uses indexed references', async t => {
  const root = temporary(t), photos = path.join(root, 'uploads/report-form'); fs.mkdirSync(photos, { recursive: true });
  fs.writeFileSync(path.join(photos, 'shared.webp'), 'shared'); fs.writeFileSync(path.join(photos, 'orphan.webp'), 'orphan');
  const rows = [{ id: 1, photos_json: '["/uploads/report-form/shared.webp"]', form_lists_snapshot_json: '{"placementSurvey":{"photos":{"entrance":"/uploads/report-form/entry.webp"}}}', deleted_at: 'old' }];
  const refs = new Set(), statements = []; let state = { cursor_id: 0, completed: 0 }, queue = ['shared.webp', 'orphan.webp'];
  const connection = { beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {}, query: async (sql, params = []) => {
    statements.push(sql);
    if (sql.startsWith('SELECT cursor_id')) return [[state]];
    if (sql.includes('WHERE id > ? ORDER BY id')) return [rows.filter(row => row.id > params[0])];
    if (sql.startsWith('INSERT IGNORE INTO report_form_photo_references')) { for (let i = 0; i < params.length; i += 2) refs.add(params[i]); return [{}]; }
    if (sql.startsWith('UPDATE report_form_photo_reference_state')) { state = { cursor_id: params[0], completed: params[1] }; return [{}]; }
    throw new Error(sql);
  } };
  const pool = { getConnection: async () => connection, query: async (sql, params = []) => {
    statements.push(sql);
    if (sql.startsWith('SELECT filename')) return [queue.map(filename => ({ filename }))];
    if (sql.startsWith('SELECT submission_id')) return [refs.has(params[0]) ? [{ submission_id: 1 }] : []];
    if (sql.startsWith('DELETE FROM report_form_duplicate_photo_cleanup')) { queue = queue.filter(name => name !== params[0]); return [{}]; }
    throw new Error(sql);
  } };
  await require('../services/reportFormDuplicateFiles').drainDuplicatePhotoCleanup({ pool, rootDir: root });
  assert.ok(refs.has('entry.webp')); assert.equal(state.completed, 1);
  assert.ok(fs.existsSync(path.join(photos, 'shared.webp'))); assert.equal(fs.existsSync(path.join(photos, 'orphan.webp')), false);
  assert.deepEqual(queue, []); assert.ok(!statements.some(sql => /JSON_SEARCH|JSON_CONTAINS/.test(sql)));
});

test('audit delivery inserts and removes outbox rows in the same transaction and retries failed insertion', async t => {
  const key = require.resolve('../services/auditService'), previous = require.cache[key];
  require.cache[key] = { id: key, loaded: true, exports: { ensureAuditTable: async () => true } };
  t.after(() => { if (previous) require.cache[key] = previous; else delete require.cache[key]; });
  let rows = [{ id: 1, payload: { entityType: 'report_form_public_submit', entityId: 'accepted', action: 'accepted', createdBy: '', after: { submissionId: 7 } } }];
  let failed = true, committed = 0, rolledBack = 0, inserts = 0;
  const pool = { getConnection: async () => {
    let working;
    return { beginTransaction: async () => { working = [...rows]; }, commit: async () => { rows = working; committed++; }, rollback: async () => { rolledBack++; }, release() {}, query: async (sql, params) => {
      if (sql.startsWith('SELECT id, payload')) return [working];
      if (sql.startsWith('INSERT INTO audit_logs')) { if (failed) { failed = false; throw new Error('disk retry'); } inserts++; return [{}]; }
      if (sql.startsWith('DELETE FROM report_form_audit_outbox')) { working = working.filter(row => row.id !== params[0]); return [{}]; }
      throw new Error(sql);
    } };
  } };
  const { drainAudits } = require('../services/reportFormBackground');
  await assert.rejects(drainAudits(pool), /disk retry/); assert.equal(rows.length, 1); assert.equal(rolledBack, 1);
  await drainAudits(pool); assert.equal(rows.length, 0); assert.equal(committed, 1); assert.equal(inserts, 1);
});

test('a lost upload acknowledgement can be confirmed without uploading photos again', async () => {
  const storage = new Map(); let uploads = 0, checks = 0;
  const window = { FormData, localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    fetch() {}, AbortController, apiClient: { json: async (_url, options) => { checks++; assert.ok(options.body.requestKey); return { success: true, submissionId: 7, replayed: true }; } },
    XMLHttpRequest: class { open() {} send() { uploads++; this.onerror(); } }
  };
  const context = { window, FormData, setTimeout, clearTimeout, WeakMap, Date, Math, Object, Set, Promise }; vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/report-form-api.js'), 'utf8'), context);
  const body = () => { const value = new FormData(); value.append('machineNumber', '77'); value.append('city', 'Москва'); return value; };
  const first = body(); assert.equal(await window.ReportFormApi.checkAttempt(first), null); assert.equal(checks, 0);
  await window.ReportFormApi.upload('/submit', { body: first }); assert.equal(uploads, 1);
  const result = await window.ReportFormApi.checkAttempt(body()); assert.equal(result.data.submissionId, 7); assert.equal(uploads, 1); assert.equal(checks, 1); assert.equal(storage.size, 0);
  const pending = body(); assert.equal(await window.ReportFormApi.checkAttempt(pending), null);
  await window.ReportFormApi.upload('/submit', { body: pending });
  window.ReportFormApi.resetAttempt();
  const next = body(); assert.equal(await window.ReportFormApi.checkAttempt(next), null); assert.notEqual(next.get('requestKey'), pending.get('requestKey')); assert.equal(checks, 1);
});

test('clock formatter is reused and the same minute is calculated only once', () => {
  const source = fs.readFileSync(path.join(__dirname, '../routes/polygonStats.js'), 'utf8');
  let formats = 0, constructed = 0;
  const context = { Date, Intl: { DateTimeFormat: class { constructor() { constructed++; } formatToParts() { formats++; return [{ type: 'hour', value: '19' }, { type: 'minute', value: '30' }]; } } } };
  vm.createContext(context); vm.runInContext(source.slice(source.indexOf('const moscowClockFormatter'), source.indexOf('function publicMachinePayload')), context);
  const now = new Date('2026-10-15T16:30:00Z');
  for (let i = 0; i < 5000; i++) assert.equal(context.moscowMinutesNow(now), 1170);
  assert.equal(constructed, 1); assert.equal(formats, 1);
  context.moscowMinutesNow(new Date(+now + 60000)); assert.equal(formats, 2);
});

test('polygon aggregate worker caches the version and invalidates after vending replacement', async t => {
  const root = temporary(t), file = path.join(root, 'vending.csv');
  const header = 'id;display_number;franchisee_id;status;latitude;longitude;cells_total;FreeCellsCount\n';
  const row = n => ';' + n + ';' + M + ';ok;55.5;37.5;8;4\n';
  fs.writeFileSync(file, header + row(77));
  const config = [{ city: M, dataDir: root, polygonsDir: path.join(root, 'msk/polygons') }];
  const { polygonStatsBatch } = require('../services/taskDataCache');
  const options = { now: new Date('2026-10-15T12:00:00Z'), nrp: [] };
  const first = await polygonStatsBatch(config, options), cached = await polygonStatsBatch(config, options);
  assert.equal(first, cached); assert.equal(first[0].stats.total, 1);
  fs.writeFileSync(file, header + row(77) + row(78));
  const replaced = await polygonStatsBatch(config, options); assert.equal(replaced[0].stats.total, 2);
});

test('salary worker stores CSV separately and job status contains only a result URL', async t => {
  const root = temporary(t), cwd = process.cwd(); process.chdir(root); t.after(() => process.chdir(cwd));
  fs.mkdirSync('data'); fs.mkdirSync('uploads');
  fs.writeFileSync('data/vending.csv', 'id;display_number;franchisee_id;status;latitude;longitude\n;77;' + M + ';ok;55.5;37.5');
  const header = ['ID задачи','ID исполнителя','ФИО исполнителя','ID слота','ID локации','Название','ID вендинга','Тип задачи','Резолюция','Регион','Дата создания','Дата назначения','Итоговый статус','Дата итогового статуса'];
  const row = ['1','10','Иван Иванов','s1','l1','Точка','77','NRP','',M,'2026-05-01T09:00:00+03:00','2026-05-01T09:10:00+03:00','Выполнена','2026-05-01T09:30:00+03:00'];
  const replacements = { '../services/salarySettings': { ...require('../services/salarySettings'), getSalarySettings: async () => ({}) }, '../services/auditService': { logAudit: async () => true } };
  for (const [name, exports] of Object.entries(replacements)) { const key = require.resolve(name), previous = require.cache[key]; require.cache[key] = { id: key, loaded: true, exports }; t.after(() => { if (previous) require.cache[key] = previous; else delete require.cache[key]; }); }
  const routeKey = require.resolve('../routes/salary'), previousRoute = require.cache[routeKey]; delete require.cache[routeKey]; t.after(() => { if (previousRoute) require.cache[routeKey] = previousRoute; else delete require.cache[routeKey]; });
  const express = require('express'), app = express(); app.locals.salaryJobsDir = path.join(root, 'jobs');
  app.use((req, _res, next) => { req.authUser = { login: req.headers['x-owner'] || 'owner', role: 'admin' }; next(); });
  app.use('/salary', require('../routes/salary'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const form = new FormData(); form.append('file', new Blob([header.join(';') + '\n' + row.join(';')]), 'salary.csv'); form.append('fileType', 'mover'); form.append('city', M);
  const accepted = await fetch(base + '/salary/jobs', { method: 'POST', body: form }); assert.equal(accepted.status, 202); const { jobId } = await accepted.json();
  let job;
  for (let i = 0; i < 200; i++) { job = await (await fetch(base + '/salary/jobs/' + jobId)).json(); if (job.state !== 'running') break; await sleep(10); }
  assert.equal(job.state, 'done', JSON.stringify(job)); assert.equal(job.result.csvData, undefined); assert.ok(job.result.resultUrl);
  const resultUrl = base + '/salary/jobs/' + jobId + '/result';
  assert.equal((await fetch(resultUrl, { headers: { 'x-owner': 'other' } })).status, 404);
  const result = await (await fetch(resultUrl)).json(); assert.equal(result.employees.length, 1); assert.equal(result.csvData, undefined);
  const csv = await fetch(base + '/salary/jobs/' + jobId + '/csv'); assert.equal(csv.status, 200); assert.match(await csv.text(), /Иван Иванов/);
  for (let i = 0; i < 100; i++) { const saved = JSON.parse(fs.readFileSync(path.join(root, 'jobs', jobId + '.json'), 'utf8')); if (saved.state === 'done') { assert.equal(saved.result.csvData, undefined); assert.equal(saved.result.employees, undefined); return; } await sleep(10); }
  assert.fail('completed state not saved');
});

test('registered preview handler serves private cached images from its hidden directory', async t => {
  const root = temporary(t), photos = path.join(root, 'uploads/report-form'); fs.mkdirSync(photos, { recursive: true });
  await require('sharp')({ create: { width: 800, height: 600, channels: 3, background: '#6789ab' } }).jpeg().toFile(path.join(photos, 'main.jpg'));
  const express = require('express'), app = express(), source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const start = source.indexOf("app.get('/uploads/report-form/:filename/preview'");
  const context = { app, require: require('module').createRequire(path.join(__dirname, '../server.js')), path, process: { cwd: () => root }, requireUploadAccess: (req, res, next) => req.headers['x-owner'] ? next() : res.status(403).end() };
  vm.createContext(context); vm.runInContext(source.slice(start, source.indexOf('\n});', start) + 4), context);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/uploads/report-form/main.jpg/preview';
  assert.equal((await fetch(url)).status, 403);
  const response = await fetch(url, { headers: { 'x-owner': 'owner' } }); assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /image\/webp/); assert.match(response.headers.get('cache-control'), /private/);
  assert.ok((await response.arrayBuffer()).byteLength > 0);
});

test('saved duplicate confirmation does not wait for legacy cleanup or audit delivery', async t => {
  const root = temporary(t), cwd = process.cwd(); process.chdir(root); t.after(() => process.chdir(cwd));
  fs.mkdirSync('data'); fs.mkdirSync('uploads');
  const replacements = {
    '../services/reportFormDb': { isReady: async () => true, getConfig: async () => ({ fioOptionsByCity: { Москва: ['Иван'] }, categoryOptions: ['NRP'] }),
      saveSubmissionDeduplicated: async () => ({ submissionId: 7, deduplicated: true, removedCount: 0 }), cleanupDuplicatePhotos: () => new Promise(() => {}) },
    '../services/auditService': { logAudit: () => new Promise(() => {}) },
    '../services/reportFormBackground': { scheduleReportBackground() {} }
  };
  const routeKey = require.resolve('../routes/reportForm'), previousRoute = require.cache[routeKey]; delete require.cache[routeKey];
  t.after(() => { if (previousRoute) require.cache[routeKey] = previousRoute; else delete require.cache[routeKey]; });
  for (const [name, exports] of Object.entries(replacements)) { const key = require.resolve(name), previous = require.cache[key]; require.cache[key] = { id: key, loaded: true, exports }; t.after(() => { if (previous) require.cache[key] = previous; else delete require.cache[key]; }); }
  const express = require('express'), app = express(); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const image = await require('sharp')({ create: { width: 32, height: 32, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  const body = new FormData(); for (const [key, value] of Object.entries({ city: 'Москва', fio: 'Иван', machineNumber: '77', category: 'NRP', online: 'Да' })) body.append(key, value); body.append('photos', new Blob([image], { type: 'image/jpeg' }), 'photo.jpg');
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/public/report-form/submit', { method: 'POST', body, signal: AbortSignal.timeout(2000) });
  assert.equal(response.status, 200); assert.equal((await response.json()).submissionId, 7);
});

test('completed attempt lookup rejects a changed fingerprint and a missing or deleted report', async t => {
  let row = { fingerprint: 'fingerprint', submission_id: 7, existing_id: 7, deleted_at: null }, reads = 0;
  const dbKey = require.resolve('../services/db'), serviceKey = require.resolve('../services/reportFormDb');
  const previous = [dbKey, serviceKey].map(key => [key, require.cache[key]]);
  require.cache[dbKey] = { id: dbKey, loaded: true, exports: { getPool: async () => ({ query: async (sql, params) => { reads++; assert.match(sql, /request_key = \?/); assert.equal(params[0], 'key'); return [[row]]; } }) } };
  delete require.cache[serviceKey]; t.after(() => { for (const [key, value] of previous) if (value) require.cache[key] = value; else delete require.cache[key]; });
  const { completedAttempt } = require('../services/reportFormDb');
  assert.equal((await completedAttempt('key', 'fingerprint')).submissionId, 7); assert.equal(reads, 1);
  await assert.rejects(completedAttempt('key', 'changed'), error => error.status === 409);
  row = { ...row, existing_id: null }; await assert.rejects(completedAttempt('key', 'fingerprint'), error => error.status === 409);
  row = null; assert.equal(await completedAttempt('key', 'fingerprint'), null);
});
