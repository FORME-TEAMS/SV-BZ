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

test('legacy duplicate endpoint returns no matches without querying reports or the database', async t => {
  mockModules(t, { '../services/db': { getPool: async () => { throw new Error('database must not be consulted'); }, isDevFallbackEnabled: () => false } }, ['../services/reportFormDb', '../routes/reportForm']);
  const app = express(); app.use('/api', require('../routes/reportForm'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/public/report-form/duplicates';
  for (const machineNumber of ['00077.0', '1'.repeat(256)]) {
    const response = await fetch(endpoint + '?' + new URLSearchParams({ city: 'Москва', machineNumber, category: 'NRP' }));
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { count: 0, items: [] });
  }
});
