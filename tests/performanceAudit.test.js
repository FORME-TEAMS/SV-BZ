process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const express = require('express');
const { buildCsv, parseCsvText } = require('../services/csvService');
const { normalizeStationKey } = require('../services/stationKey');
const M = '76663cd1-710b-490f-aabc-997660fee3f7';
const station = 'cb0e1fc0-b05c-4c29-b1c1-626246619f47';
function temporary(t) { const dir = fs.mkdtempSync(path.join(__dirname, '.audit-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }
function modules(t, replacements, fresh) {
  const previous = new Map([...Object.keys(replacements), ...fresh].map(name => { const key = require.resolve(name); return [key, require.cache[key]]; }));
  for (const [name, exports] of Object.entries(replacements)) { const key = require.resolve(name); require.cache[key] = { id: key, loaded: true, exports }; }
  for (const name of fresh) delete require.cache[require.resolve(name)];
  t.after(() => { for (const [key, value] of previous) if (value) require.cache[key] = value; else delete require.cache[key]; });
}
async function serve(t, router, prefix = '/api') {
  const app = express(); app.use(express.json()); app.use((req, _res, next) => { req.authUser = { login: 'audit', role: 'admin' }; next(); }); app.use(prefix, router);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve))); return 'http://127.0.0.1:' + server.address().port;
}

test('CSV round trip preserves multiline comments, quoted JSON, BOM and all delimiters', () => {
  const values = [['77', 'first\nsecond\r\nthird', JSON.stringify({ note: 'a "quote", comma; tab\t', list: [1, 2] })]];
  for (const delimiter of [',', ';', '\t']) for (const bom of [true, false]) {
    const parsed = parseCsvText(buildCsv(['id', 'comment', 'json'], values, { delimiter, bom }));
    assert.equal(parsed.rows.length, 1); assert.deepEqual(parsed.rows[0].values, values[0]);
  }
  assert.throws(() => parseCsvText('id,comment\n1,"broken'), /кавычка/);
});

test('UUID and display-number station keys never collide', () => {
  assert.equal(normalizeStationKey(station.toUpperCase()), station);
  assert.equal(normalizeStationKey('00077.0'), '77');
  assert.notEqual(normalizeStationKey(station), normalizeStationKey(station.replace(/\D/g, '')));
});

test('real report DB module saves details through PATCH and uses full filtered counts on page 2', async t => {
  const queries = [], row = { id: 1, city: 'Москва', fio: 'Иван', machine_number: '77', category: 'NRP', status: 'new', assignee: '', admin_note: '', created_at: new Date(), photos_json: '[]', form_lists_snapshot_json: '{}' };
  const pool = { query: async (sql, params = []) => {
    queries.push({ sql, params });
    if (sql.startsWith('UPDATE report_form_submissions SET assignee')) { row.assignee = params[0]; row.admin_note = params[1]; return [{ affectedRows: 1 }]; }
    if (sql.includes('COUNT(*) AS count')) return [[{ city: 'Москва', category: 'NRP', count: 45, category_count: 45, missing: 0 }]];
    if (sql.includes('FROM report_form_config')) return [[{ fio_options_by_city_json: '{"Москва":["Иван"]}', category_options_json: '["NRP"]', config_extra_json: '{}' }]];
    if (sql.includes('WHERE id = ?')) return [[row]];
    if (sql.includes('FROM report_form_submissions')) return [Array.from({ length: 20 }, (_, i) => ({ ...row, id: 21 + i }))];
    throw new Error('Unexpected SQL: ' + sql);
  } };
  modules(t, { '../services/db': { getPool: async () => pool }, '../services/auditService': { logAudit: async () => true } }, ['../services/reportFormDb', '../routes/reportForm']);
  const base = await serve(t, require('../routes/reportForm'));
  const updated = await fetch(base + '/api/report-form/submissions/1/details', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignee: 'Ответственный', adminNote: 'Заметка' }) });
  assert.equal(updated.status, 200); assert.equal((await updated.json()).item.adminNote, 'Заметка');
  const response = await fetch(base + '/api/report-form/submissions?city=Москва&category=NRP&from=2026-10-14&to=2026-10-15&limit=20&offset=20');
  assert.equal(response.status, 200); const data = await response.json();
  assert.equal(data.items.length, 20); assert.equal(data.total, 45); assert.equal(data.cityStats.visibleRowsByCity.Москва, 45); assert.equal(data.categoryCounts.NRP, 45);
  const list = queries.find(query => query.sql.includes('ORDER BY created_at DESC, id DESC'));
  assert.ok(list); assert.doesNotMatch(list.sql, /DATE\(created_at\)/);
  assert.ok(list.params.includes(Date.parse('2026-10-14T00:00:00+03:00') / 1000));
  assert.ok(list.params.includes(Date.parse('2026-10-16T00:00:00+03:00') / 1000));
  const count = queries.find(query => query.sql.includes('COUNT(*) AS count'));
  assert.deepEqual(count.params, list.params.slice(0, -2)); assert.doesNotMatch(count.sql, /LIMIT/);
});

test('API client preserves external cancellation and combines bootstrap requests', async () => {
  let calls = 0, pending;
  const window = {};
  const context = { window, AbortController, FormData, setTimeout, clearTimeout, Date, fetch: (_url, options) => {
    calls++;
    return new Promise((resolve, reject) => { pending = () => resolve({ ok: true, json: async () => ({ user: { login: 'test' } }) }); options.signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })), { once: true }); });
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/apiClient.js'), 'utf8'), context);
  const external = new AbortController(), cancelled = window.apiClient.json('/large-map', { signal: external.signal });
  external.abort(); await assert.rejects(cancelled, error => error.name === 'AbortError');
  const first = window.apiClient.json('/api/me'), second = window.apiClient.json('/api/me'); assert.equal(first, second); assert.equal(calls, 2);
  pending(); assert.equal((await first).user.login, 'test');
});

test('password derivation stays compatible while yielding the event loop', async () => {
  const { hashPassword } = require('../services/authService');
  const salt = '0123456789abcdef0123456789abcdef'; let yielded = false;
  setImmediate(() => { yielded = true; });
  const result = await hashPassword('ComplexPass123!', salt);
  assert.equal(yielded, true); assert.equal(result.salt, salt);
  // Read the production parameters to assert compatibility with stored hashes.
  const source = fs.readFileSync(path.join(__dirname, '../services/authService.js'), 'utf8');
  const iterations = Number(source.match(/PBKDF2_ITERATIONS = (\d+)/)[1]);
  const length = Number(source.match(/KEY_LENGTH = (\d+)/)[1]);
  const digest = source.match(/DIGEST = '([^']+)'/)[1];
  assert.equal(result.hash, crypto.pbkdf2Sync('ComplexPass123!', salt, iterations, length, digest).toString('hex'));
});

test('database acquisition deadline releases a late connection and returns controlled overload', async () => {
  process.env.MYSQL_ACQUIRE_TIMEOUT_MS = '100';
  const { boundPool } = require('../services/dbLimits'); let complete, released = 0;
  const pool = boundPool({ getConnection: () => new Promise(resolve => { complete = resolve; }) });
  await assert.rejects(pool.getConnection(), error => error.status === 503);
  complete({ release() { released++; } }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(released, 1); delete process.env.MYSQL_ACQUIRE_TIMEOUT_MS;
});

test('health is live without querying SQL, and rate counters have bounded memory', async t => {
  let queries = 0;
  modules(t, { '../services/db': { getPool: async () => { queries++; throw new Error('offline'); }, hasConfig: () => true } }, ['../services/healthService']);
  let payload;
  await require('../services/healthService').sendHealth({}, { status(code) { assert.equal(code, 200); return this; }, json(value) { payload = value; } });
  assert.equal(payload.status, 'ok'); assert.equal(queries, 0);
  const { BoundedRateMap } = require('../services/boundedRateMap'); const rates = new BoundedRateMap(3); t.after(() => clearInterval(rates.timer));
  for (let i = 0; i < 20; i++) rates.set(i, { resetAt: Date.now() + 1000 }); assert.equal(rates.size, 3);
  rates.prune(Date.now() + 2000); assert.equal(rates.size, 0);
});

test('file replacement lease coordinates independent processes and releases after completion', async t => {
  const directory = path.join(temporary(t), 'replace.lock');
  const { acquireFileLease } = require('../services/fileLease'); const release = await acquireFileLease(directory);
  t.after(release);
  const { spawn } = require('child_process');
  const code = "require('./services/fileLease').acquireFileLease(process.argv[1]).then(release=>release().then(()=>process.exit(1)),e=>process.exit(e.status===409?0:2))";
  const child = spawn(process.execPath, ['-e', code, directory], { cwd: path.join(__dirname, '..') });
  const exit = await new Promise(resolve => child.once('exit', resolve)); assert.equal(exit, 0);
  await release(); const next = await acquireFileLease(directory); await next();
});

test('preview is smaller, preserves full photo and duplicate cleanup removes preview too', async t => {
  const root = temporary(t), photoDir = path.join(root, 'uploads/report-form'); fs.mkdirSync(photoDir, { recursive: true }); fs.mkdirSync(path.join(root, 'data'));
  const sharp = require('sharp'), source = path.join(photoDir, 'main.jpg');
  await sharp({ create: { width: 1800, height: 1200, channels: 3, background: '#56789a' } }).jpeg().toFile(source);
  const before = fs.readFileSync(source);
  const preview = await require('../services/reportPhotoPreview').reportPhotoPreview(photoDir, 'main.jpg');
  assert.ok((await sharp(preview).metadata()).width <= 400); assert.deepEqual(fs.readFileSync(source), before);
  const file = path.join(root, 'data/report_form_submissions.json');
  const record = { id: 1, city: 'Москва', machineNumber: '77', createdAt: new Date().toISOString(), photos: [] };
  fs.writeFileSync(file, JSON.stringify([record]));
  const cleanup = require('../services/reportFormDuplicateFiles'); cleanup.saveJsonSubmissionDeduplicated(file, { ...record, photos: ['/uploads/report-form/main.jpg'] });
  await cleanup.drainDuplicatePhotoCleanup({ rootDir: root }); assert.equal(fs.existsSync(preview), false); assert.equal(fs.existsSync(source), false);
});

test('remote workshifts share refresh and reuse ETag without rewriting successful data', async t => {
  const http = require('http'), dir = temporary(t);
  let downloads = 0, conditional = 0;
  const server = http.createServer((req, res) => {
    downloads++;
    if (req.headers['if-none-match'] === '"v1"') { conditional++; res.writeHead(304); return res.end(); }
    res.setHeader('ETag', '"v1"'); res.end('id,name\n1,shift');
  });
  server.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const previous = process.env.WORKSHIFTS_REMOTE_URL;
  process.env.WORKSHIFTS_REMOTE_URL = 'http://127.0.0.1:' + server.address().port + '/workshifts_2026_10_15.csv';
  t.after(() => { if (previous === undefined) delete process.env.WORKSHIFTS_REMOTE_URL; else process.env.WORKSHIFTS_REMOTE_URL = previous; });
  const source = require('../services/workshiftsSource'), app = { locals: { remoteWorkshiftsCacheDir: dir } };
  const first = source.refreshRemoteWorkshifts(app), shared = source.refreshRemoteWorkshifts(app);
  assert.equal(first, shared); const file = await first;
  const modified = fs.statSync(file).mtimeMs;
  await source.refreshRemoteWorkshifts(app);
  assert.equal(downloads, 2); assert.equal(conditional, 1); assert.equal(fs.statSync(file).mtimeMs, modified);
  assert.equal(fs.readFileSync(file, 'utf8'), 'id,name\n1,shift');
});

test('salary job responds before calculation, reports progress and enforces owner and persists its completed result', async t => {
  const dir = temporary(t);
  let finish;
  modules(t, {
    '../services/salarySettings': { getSalarySettings: async () => ({}) },
    '../services/auditService': { logAudit: async () => true },
    '../services/salaryCalculator': { calculateSalary: async (_file, _fs, _interval, _type, _settings, options) => {
      options.onProgress({ stage: 'calculating', percent: 35 });
      await new Promise(resolve => { finish = resolve; });
      return { csv: 'result', cityStats: {}, employeesData: [], stats: {} };
    } }
  }, ['../routes/salary']);
  const app = express(); app.locals.salaryJobsDir = dir;
  app.use((req, _res, next) => { req.authUser = { login: req.headers['x-owner'] || 'audit', role: 'admin' }; next(); });
  app.use('/salary', require('../routes/salary'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const before = new Set(fs.readdirSync('uploads'));
  t.after(() => { for (const name of fs.readdirSync('uploads')) if (!before.has(name)) fs.rmSync(path.join('uploads', name), { force: true }); });
  const form = new FormData(); form.append('file', new Blob(['id\n1']), 'salary.csv');
  const queued = await fetch(base + '/salary/jobs', { method: 'POST', body: form });
  assert.equal(queued.status, 202); const { jobId } = await queued.json();
  let progress;
  for (let i = 0; i < 30; i++) {
    progress = await (await fetch(base + '/salary/jobs/' + jobId)).json();
    if (progress.progress.percent === 35) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(progress.state, 'running'); assert.equal(progress.progress.percent, 35);
  assert.equal((await fetch(base + '/salary/jobs/' + jobId, { headers: { 'x-owner': 'other' } })).status, 404);
  finish();
  let result;
  for (let i = 0; i < 30; i++) {
    result = await (await fetch(base + '/salary/jobs/' + jobId)).json();
    if (result.state === 'done') break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(result.state, 'done'); assert.equal(result.result.csvData, 'result');
  for (let i = 0; i < 30; i++) {
    const saved = JSON.parse(fs.readFileSync(path.join(dir, jobId + '.json'), 'utf8'));
    if (saved.state === 'done') { assert.equal(saved.owner, 'audit'); return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('completed job must be persisted for another process');
});

test('real salary worker calculates and formats CSV while reporting progress', async t => {
  const dir = temporary(t), file = path.join(dir, 'salary.csv');
  const headers = ['ID задачи','ID исполнителя','ФИО исполнителя','ID слота','ID локации','Название','ID вендинга','Тип задачи','Резолюция','Регион','Дата создания','Дата назначения','Итоговый статус','Дата итогового статуса'];
  fs.writeFileSync(file, headers.join(';') + '\n' + ['1','10','Иван Иванов','s1','l1','Точка','77','NRP','',M,'2026-05-01T09:00:00+03:00','2026-05-01T09:10:00+03:00','Выполнена','2026-05-01T09:30:00+03:00'].join(';'));
  fs.writeFileSync(path.join(dir, 'vending.csv'), 'id;display_number;franchisee_id;status;latitude;longitude\n' + station + ';77;' + M + ';ok;55.5;37.5');
  const stages = [];
  const result = await require('../services/salaryCalculator').calculateSalary(file, fs, 30, 'mover', undefined, {
    background: true, formatReport: true, vendingsDataDir: dir, allowedCities: [M], cityMeta: { cityScopeLabel: 'Москва', cityFilter: M },
    onProgress: progress => stages.push(progress.stage)
  });
  assert.equal(typeof result.csv, 'string'); assert.ok(result.csv.includes('ФИО'));
  assert.equal(result.employeesData.length, 1); assert.ok(stages.includes('reading')); assert.ok(stages.includes('formatting'));
});
