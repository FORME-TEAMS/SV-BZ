process.env.DB_ENABLED = 'false';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const { normalizeReportMachineNumber, duplicateMachinePattern } = require('../services/reportFormMachineNumber');

function mockModules(t, replacements, fresh) {
  const names = [...Object.keys(replacements), ...fresh].map(name => require.resolve(name));
  const previous = new Map(names.map(name => [name, require.cache[name]]));
  for (const [name, exports] of Object.entries(replacements)) { const id = require.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports }; }
  fresh.forEach(name => delete require.cache[require.resolve(name)]);
  t.after(() => { for (const [name, value] of previous) { if (value) require.cache[name] = value; else delete require.cache[name]; } });
}

test('parallel audit writes share initialization and warmed writes use one INSERT each', async t => {
  const statements = []; let release;
  const pool = { query: async sql => {
    statements.push(sql);
    if (sql.startsWith('CREATE TABLE')) return new Promise(resolve => { release = resolve; });
    if (sql.startsWith('SHOW COLUMNS')) return [[{ Field: 'changes_json' }]];
    return [{ insertId: 1 }];
  } };
  mockModules(t, { '../services/db': { getPool: async () => pool, isDevFallbackEnabled: () => false } }, ['../services/auditService']);
  const audit = require('../services/auditService');
  const pending = [1, 2, 3].map(id => audit.logAudit({ entityType: 'fixture', action: 'accepted', entityId: id }));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(statements.length, 1);
  release([[]]); assert.deepEqual(await Promise.all(pending), [true, true, true]);
  assert.equal(statements.filter(sql => sql.startsWith('CREATE TABLE')).length, 1);
  assert.equal(statements.filter(sql => sql.startsWith('SHOW COLUMNS')).length, 1);
  const before = statements.length;
  assert.equal(await audit.logAudit({ entityType: 'fixture', action: 'accepted' }), true);
  assert.equal(statements.length - before, 1); assert.match(statements.at(-1), /^INSERT INTO audit_logs/);
});

test('audit initialization retries after failure and a replacement pool initializes independently', async t => {
  let creates = 0, fail = true;
  const query = async sql => {
    if (sql.startsWith('CREATE TABLE')) { creates++; if (fail) { fail = false; throw new Error('fixture initialization failure'); } }
    return sql.startsWith('SHOW COLUMNS') ? [[{ Field: 'changes_json' }]] : [{ insertId: 1 }];
  };
  let pool = { query };
  mockModules(t, { '../services/db': { getPool: async () => pool, isDevFallbackEnabled: () => false } }, ['../services/auditService']);
  const audit = require('../services/auditService');
  assert.equal(await audit.logAudit({ entityType: 'fixture', action: 'accepted' }), false);
  assert.equal(await audit.logAudit({ entityType: 'fixture', action: 'accepted' }), true);
  pool = { query }; assert.equal(await audit.logAudit({ entityType: 'fixture', action: 'accepted' }), true);
  assert.equal(creates, 3);
});

test('duplicate candidates preserve numeric legacy forms and agree with client normalization', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/report-form.js'), 'utf8');
  const context = {}; vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function normalizeMachineNumberValue('), source.indexOf('function currentMachineNumberValue(')), context);
  for (const value of ['77', '00077.0', '77,00', ' 0 7 7 . 0 0 ', '770', '0', '000.00', 'A+7', 'A+7.0', 'A[7]']) {
    const normalized = normalizeReportMachineNumber(value);
    assert.equal(normalized, context.normalizeMachineNumberValue(value).toLowerCase());
    const pattern = new RegExp(duplicateMachinePattern(normalized).replaceAll('[[:space:]]', '\\s'), 'i');
    assert.ok(pattern.test(value), value);
  }
  const seventySeven = new RegExp(duplicateMachinePattern('77').replaceAll('[[:space:]]', '\\s'), 'i');
  assert.equal(seventySeven.test('177'), false); assert.equal(seventySeven.test('770'), false);
  const literal = new RegExp(duplicateMachinePattern('a+7').replaceAll('[[:space:]]', '\\s'), 'i');
  assert.equal(literal.test('aaa7'), false);
});

test('real duplicate route uses only scoped machine metadata, not unrelated search fields or snapshots', async t => {
  const dir = fs.mkdtempSync(path.join(__dirname, '.duplicate-speed-')), cwd = process.cwd();
  process.chdir(dir); t.after(() => { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); });
  const records = [
    ...Array.from({ length: 8 }, (_, i) => ({ id: i + 1, city: 'Москва', machine_number: '77', category: 'NRP', status: 'new', created_at: `2026-10-${String(i + 1).padStart(2, '0')}` })),
    { id: 33, city: '', machine_number: '00077.0', category: 'NRP', status: 'done', created_at: '2026-10-15' },
    { id: 99, city: 'Санкт-Петербург', machine_number: '77', category: 'NRP', created_at: '2026-10-16' },
    { id: 100, city: 'Москва', machine_number: '77', category: 'Другое', created_at: '2026-10-17' },
    { id: 101, city: 'Москва', machine_number: '77', category: 'NRP', deleted_at: '2026-10-17', created_at: '2026-10-17' },
    { id: 102, city: 'Москва', machine_number: '177', category: 'NRP', fio: '77', description: '77', created_at: '2026-10-18' }
  ];
  const queries = [];
  const pool = { query: async (sql, params) => {
    queries.push({ sql, params });
    assert.match(sql, /SELECT id, machine_number, category, status, created_at/);
    assert.doesNotMatch(sql, /photos_json|snapshot|CONCAT_WS|description|\bfio\b/);
    const [city, category, machine, pattern] = params;
    const regex = new RegExp(pattern.replaceAll('[[:space:]]', '\\s'), 'i');
    return [records.filter(row => !row.deleted_at && (row.city === city || (!row.city && sql.includes('OR city IS NULL'))) && row.category === category && (row.machine_number === machine || regex.test(row.machine_number)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).slice(0, 20)];
  } };
  mockModules(t, { '../services/db': { getPool: async () => pool, isDevFallbackEnabled: () => false }, '../services/auditService': { logAudit: async () => true } }, ['../services/reportFormDb', '../routes/reportForm']);
  const app = express(); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/public/report-form/duplicates';
  const response = await fetch(endpoint + '?' + new URLSearchParams({ city: 'Москва', machineNumber: '00077.0', category: 'NRP' }));
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json(); assert.equal(data.count, 5); assert.equal(data.items[0].id, 33);
  assert.ok(data.items.every(row => ![99, 100, 101, 102].includes(row.id)));
  assert.deepEqual(Object.keys(data.items[0]).sort(), ['category', 'createdAt', 'id', 'status']);
  const spb = await (await fetch(endpoint + '?' + new URLSearchParams({ city: 'Санкт-Петербург', machineNumber: '77', category: 'NRP' }))).json();
  assert.equal(spb.count, 1); assert.equal(spb.items[0].id, 99);
  const repository = require('../services/reportFormDb');
  const before = queries.length;
  assert.deepEqual(await repository.findRecentDuplicates({ city: 'Москва', machineNumber: '1'.repeat(256), category: 'NRP' }), []);
  assert.equal(queries.length, before);
  const attack = "NRP' OR 1=1 --";
  assert.deepEqual(await repository.findRecentDuplicates({ city: 'Москва', machineNumber: '77', category: attack }), []);
  assert.equal(queries.at(-1).params[1], attack); assert.ok(!queries.at(-1).sql.includes(attack));
});
