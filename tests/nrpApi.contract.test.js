const assert = require('assert');
const path = require('path');
const fs = require('fs');
const express = require('express');
const { getObservabilitySnapshot } = require('../services/observability');

const dbModulePath = path.resolve(__dirname, '../services/db.js');
const authModulePath = path.resolve(__dirname, '../services/authService.js');

const originalConsoleError = console.error;
const originalConsoleLog = console.log;
console.error = (...args) => {
  const message = String(args[0] || '');
  if (message.includes('❌ Error in POST /:') || message.includes('❌ Error in PUT /:') || message.includes('❌ Error in DELETE /:')) return;
  originalConsoleError(...args);
};
console.log = (...args) => {
  const message = String(args[0] || '');
  if (message.includes('📤 GET /api/nrp:')) return;
  originalConsoleLog(...args);
};

const vendingsCsvPath = path.resolve(__dirname, '../data/vendings.csv');
const originalVendingsCsv = fs.existsSync(vendingsCsvPath) ? fs.readFileSync(vendingsCsvPath) : null;

const records = new Map();
const auditLogs = [];
const queries = [];
let clock = 0;

const NRP_COLUMNS = [
  'display_number', 'place_name', 'address', 'city', 'vending_type', 'cells_total',
  'last_disconnection', 'days_offline', 'franchisee_name', 'b2b', 'reason',
  'tracker', 'status', 'processing_status', 'report_date', 'is_new',
  'is_important', 'is_tracker_task', 'is_observed', 'created_by', 'deleted_at', 'deleted_by'
];

function nextDate() {
  clock += 1;
  return `2026-05-15T00:00:0${clock}.000Z`;
}

function rowFromValues(values) {
  const row = Object.fromEntries(NRP_COLUMNS.map((column, index) => [column, values[index]]));
  row.created_at = nextDate();
  row.updated_at = row.created_at;
  return row;
}


function applyCityWhere(rows, sql, params) {
  const match = String(sql).match(/city IN \(([^)]*)\)/i);
  if (!match) return rows;
  const count = (match[1].match(/\?/g) || []).length;
  const allowed = new Set(params.slice(0, count));
  return rows.filter((row) => allowed.has(row.city));
}

function whereParamIndex(sql, beforeClause) {
  const before = String(sql).split(beforeClause)[0] || '';
  return (before.match(/\?/g) || []).length;
}

function applyNrpWhere(rows, sql, params) {
  let filtered = applyCityWhere(rows, sql, params);
  const normalized = String(sql);
  if (/created_by = \?/i.test(normalized)) {
    const idx = whereParamIndex(normalized, 'created_by = ?');
    filtered = filtered.filter((row) => row.created_by === params[idx]);
  }
  if (/processing_status = \?/i.test(normalized)) {
    const idx = whereParamIndex(normalized, 'processing_status = ?');
    filtered = filtered.filter((row) => row.processing_status === params[idx]);
  }
  return filtered;
}

function applyUpdate(values) {
  const displayNumber = values[values.length - 1];
  const row = records.get(displayNumber);
  NRP_COLUMNS.slice(1).forEach((column, index) => {
    row[column] = values[index];
  });
  row.updated_at = nextDate();
  return row;
}

const fakePool = {
  async query(sql, params = []) {
    const normalized = String(sql).replace(/\s+/g, ' ').trim();
    queries.push({ sql: normalized, params });

    if (/CREATE TABLE IF NOT EXISTS audit_logs/i.test(normalized)) return [[], []];
    if (/SHOW COLUMNS FROM audit_logs/i.test(normalized)) return [[{ Field: 'changes_json' }], []];
    if (/INSERT INTO audit_logs/i.test(normalized)) {
      const [entityType, entityId, action, createdBy, before, after, changes] = params;
      auditLogs.unshift({
        id: auditLogs.length + 1,
        entity_type: entityType,
        entity_id: entityId,
        action,
        created_by: createdBy,
        before_json: before,
        after_json: after,
        changes_json: changes,
        created_at: nextDate()
      });
      return [{ affectedRows: 1, insertId: auditLogs.length }];
    }
    if (/FROM audit_logs WHERE entity_type = \? AND entity_id = \?/i.test(normalized)) {
      return [auditLogs.filter((log) => log.entity_type === params[0] && log.entity_id === params[1]).slice(0, params[2])];
    }

    if (/SELECT COUNT\(\*\) AS total FROM nrp_records/i.test(normalized)) {
      let rows = applyNrpWhere([...records.values()].filter((row) => !row.deleted_at), normalized, params);
      return [[{ total: rows.length }]];
    }
    if (/SELECT processing_status, COUNT\(\*\) AS count FROM nrp_records/i.test(normalized)) {
      const grouped = new Map();
      applyNrpWhere([...records.values()].filter((row) => !row.deleted_at), normalized, params).forEach((row) => grouped.set(row.processing_status, (grouped.get(row.processing_status) || 0) + 1));
      return [[...grouped.entries()].map(([processing_status, count]) => ({ processing_status, count }))];
    }
    if (/SELECT \* FROM nrp_records WHERE display_number = \? AND deleted_at IS NULL LIMIT 1/i.test(normalized)) {
      const row = records.get(params[0]);
      return [[row && !row.deleted_at ? row : undefined].filter(Boolean)];
    }
    if (/SELECT \* FROM nrp_records WHERE display_number = \? LIMIT 1/i.test(normalized)) {
      const row = records.get(params[0]);
      return [[row].filter(Boolean)];
    }
    if (/SELECT \* FROM nrp_records WHERE deleted_at IS NULL/i.test(normalized)) {
      let rows = applyNrpWhere([...records.values()].filter((row) => !row.deleted_at), normalized, params);
      if (/LIMIT \?/i.test(normalized)) rows = rows.slice(params[params.length - 1], params[params.length - 2] + params[params.length - 1]);
      return [rows];
    }
    if (/SELECT \* FROM nrp_records ORDER BY/i.test(normalized)) {
      return [[...records.values()]];
    }
    if (/SELECT DISTINCT created_by FROM nrp_records/i.test(normalized)) {
      const rows = applyCityWhere([...records.values()].filter((row) => !row.deleted_at && row.created_by), normalized, params);
      return [[...new Set(rows.map((row) => row.created_by))].sort().map((created_by) => ({ created_by }))];
    }
    if (/SELECT display_number FROM nrp_records/i.test(normalized)) {
      return [[...records.keys()].map((display_number) => ({ display_number }))];
    }
    if (/INSERT INTO nrp_records/i.test(normalized)) {
      if (Array.isArray(params[0]) && Array.isArray(params[0][0])) {
        params[0].forEach((values) => records.set(values[0], rowFromValues(values)));
      } else {
        records.set(params[0], rowFromValues(params));
      }
      return [{ affectedRows: 1 }];
    }
    if (/UPDATE nrp_records SET/i.test(normalized)) {
      const displayNumber = params[params.length - 1];
      const row = records.get(displayNumber);
      applyUpdate(params);
      return [{ affectedRows: 1 }];
    }
    if (/SELECT COUNT\(\*\)/i.test(normalized)) return [[{ count: records.size }]];
    throw new Error(`Unexpected SQL in nrpApi.contract.test.js: ${normalized}`);
  }
};

require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: { getPool: async () => fakePool, isDevFallbackEnabled: () => false }
};
require.cache[authModulePath] = {
  id: authModulePath,
  filename: authModulePath,
  loaded: true,
  exports: {
    listUsers: async () => [{ login: 'admin', role: 'admin', isActive: true }, { login: 'manager', role: 'manager', isActive: true }, { login: 'owner', role: 'manager', isActive: true }],
    cityScopeForQuery: (user) => user?.cityScope || [],
    canAccessCity: (user, city) => !Array.isArray(user?.cityScope) || !user.cityScope.length || user.cityScope.includes(city)
  }
};

const nrpRouter = require('../routes/nrp');
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const login = req.get('x-test-user') || 'admin';
  req.authUser = { login, role: login === 'admin' ? 'admin' : 'manager', cityScope: req.get('x-test-city-msk') ? ['Москва'] : [] };
  next();
});
app.use('/api/nrp', nrpRouter);

records.set('200', { ...rowFromValues(['200', 'Точка 200', 'Адрес 200', 'Москва', '', '', '', '', '', '', 'Причина', '', '', 'pending_tracker', '', 0, 0, 1, 0, 'admin', null, null]), updated_at: '2026-05-15T00:01:00.000Z' });
records.set('201', { ...rowFromValues(['201', 'Важная точка', 'Особый адрес', 'Москва', '', '', '', '', '', '', 'Важно', '', '', 'important', '', 0, 1, 0, 0, 'manager', null, null]), updated_at: '2026-05-15T00:01:01.000Z' });
records.set('202', { ...rowFromValues(['202', 'Архив', 'Адрес 202', 'Москва', '', '', '', '', '', '', '', '', '', 'archived', '', 0, 0, 0, 0, 'manager', null, null]), updated_at: '2026-05-15T00:01:02.000Z' });
records.set('203', { ...rowFromValues(['203', 'Складская точка', 'Адрес склада', 'Москва', '', '', '', '', '', '', '', '', '', 'warehouse', '', 0, 0, 0, 0, 'admin', null, null]), updated_at: '2026-05-15T00:01:03.000Z' });

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
}

async function uploadCsv(baseUrl, route, csv, headers = {}) {
  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), 'nrp.csv');
  const response = await fetch(`${baseUrl}${route}`, { method: 'POST', headers, body: form });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    fs.mkdirSync(path.dirname(vendingsCsvPath), { recursive: true });
    fs.writeFileSync(vendingsCsvPath, 'A,B,DisplayNumber,D,E,F,G,H,Status\n1,2,123,4,5,6,7,8,ok\n1,2,124,4,5,6,7,8,not_responding\n');
    let res = await request(baseUrl, '/api/nrp', { method: 'POST', body: { displayNumber: '123', placeName: 'Точка', address: 'Адрес' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.displayNumber, '123');
    assert.ok(res.data.version);
    const firstVersion = res.data.version;

    res = await request(baseUrl, '/api/nrp', { method: 'POST', body: { displayNumber: '123', placeName: 'Точка', address: 'Адрес' } });
    assert.strictEqual(res.status, 409);

    res = await request(baseUrl, '/api/nrp/123', { method: 'PUT', body: { tracker: 'https://tracker.example/1', version: 'stale-version' } });
    assert.strictEqual(res.status, 409);
    assert.strictEqual(res.data.code, 'NRP_VERSION_CONFLICT');

    res = await request(baseUrl, '/api/nrp/123', { method: 'PUT', body: { tracker: 'https://tracker.example/1', version: firstVersion } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.processingStatus, 'tracker');
    assert.notStrictEqual(res.data.version, firstVersion);

    res = await request(baseUrl, '/api/nrp/123', { method: 'PUT', headers: { 'x-test-user': 'manager' }, body: { reason: 'Не свой владелец' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.data.code, 'NRP_OWNER_REQUIRED');

    res = await request(baseUrl, '/api/nrp', { method: 'POST', headers: { 'x-test-user': 'owner' }, body: { displayNumber: '124', placeName: 'Своя точка', address: 'Свой адрес' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.createdBy, 'owner');
    const createdOwnerVersion = res.data.version;

    res = await request(baseUrl, '/api/nrp/creators');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.creators.includes('admin'));
    assert.ok(res.data.creators.includes('owner'));

    res = await request(baseUrl, '/api/nrp?tab=all&page=1&size=50&createdBy=owner');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.items.map((item) => item.displayNumber), ['124']);
    assert.strictEqual(res.data.filters.createdBy, 'owner');
    assert.strictEqual(res.data.counts.tracker, 0);
    assert.strictEqual(res.data.counts.unprocessed, 1);
    records.get('124').updated_at = new Date(createdOwnerVersion);
    const ownerVersion = records.get('124').updated_at.toISOString();

    res = await request(baseUrl, '/api/nrp/124', { method: 'PUT', headers: { 'x-test-user': 'owner' }, body: { reason: 'Своя правка', version: ownerVersion } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.reason, 'Своя правка');

    res = await request(baseUrl, '/api/nrp/124', { method: 'PUT', body: { reason: 'Правка админа', version: res.data.version } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.reason, 'Правка админа');


    res = await request(baseUrl, '/api/nrp', { method: 'POST', body: { displayNumber: '125', placeName: 'Питерская точка', address: 'Адрес СПБ', city: 'Санкт-Петербург' } });
    assert.strictEqual(res.status, 200);
    res = await request(baseUrl, '/api/nrp?tab=all&page=1&size=50', { headers: { 'x-test-city-msk': '1' } });
    assert.strictEqual(res.status, 200);
    assert.ok(!res.data.items.some((item) => item.displayNumber === '125'));
    res = await request(baseUrl, '/api/nrp?tab=all&page=1&size=50&city=Санкт-Петербург', { headers: { 'x-test-city-msk': '1' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['nrp|/|Санкт-Петербург'], 1);
    res = await request(baseUrl, '/api/nrp/download?tab=all&city=Санкт-Петербург', { headers: { 'x-test-city-msk': '1' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['nrp|/download|Санкт-Петербург'], 1);
    const queriesBeforeForbiddenCreate = queries.length;
    res = await request(baseUrl, '/api/nrp', { method: 'POST', headers: { 'x-test-city-msk': '1' }, body: { displayNumber: '126', placeName: 'Чужая NRP', address: 'Адрес СПБ', city: 'Санкт-Петербург' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['nrp|/|Санкт-Петербург'], 2);
    assert.ok(!queries.slice(queriesBeforeForbiddenCreate).some((query) => /INSERT INTO nrp_records/i.test(query.sql)));
    assert.ok(auditLogs.some((log) => log.entity_type === 'security' && log.action === 'city_scope_denied'));
    assert.ok(!records.has('126'));
    const importCsv = [
      'display_number,place_name,address,city',
      '127,Чужой импорт,Адрес,Санкт-Петербург',
      '128,Неизвестный импорт,Адрес,Новый Город'
    ].join('\n');
    res = await uploadCsv(baseUrl, '/api/nrp/upload/preview', importCsv, { 'x-test-city-msk': '1' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.success, false);
    assert.strictEqual(res.data.cityWarnings.forbiddenCity, 1);
    assert.strictEqual(res.data.cityWarnings.unknownCity, 1);
    assert.deepStrictEqual(res.data.cityWarnings.forbiddenRows[0], { row: 2, city: 'Санкт-Петербург' });
    assert.deepStrictEqual(res.data.cityWarnings.unknownRows[0], { row: 3, city: 'Новый Город' });
    const queriesBeforeForbiddenUpload = queries.length;
    res = await uploadCsv(baseUrl, '/api/nrp/upload', importCsv, { 'x-test-city-msk': '1' });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /неизвестным городом/);
    assert.ok(!queries.slice(queriesBeforeForbiddenUpload).some((query) => /INSERT INTO nrp_records/i.test(query.sql)));
    res = await request(baseUrl, '/api/nrp?tab=all&page=1&size=50&city=Санкт-Петербург');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.items.some((item) => item.displayNumber === '125'));
    assert.ok(res.data.items.every((item) => item.city === 'Санкт-Петербург'));
    res = await request(baseUrl, '/api/nrp/125', { method: 'PUT', headers: { 'x-test-city-msk': '1' }, body: { reason: 'Чужой город' } });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /городу/);
    assert.ok(auditLogs.some((log) => log.entity_type === 'security' && log.action === 'city_scope_denied'));

    res = await request(baseUrl, '/api/nrp/123', { method: 'DELETE' });
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.record.deletedAt);

    res = await request(baseUrl, '/api/nrp/123/restore', { method: 'POST' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.deletedAt, '');

    res = await request(baseUrl, '/api/nrp/123/history');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.logs.some((log) => log.action === 'create'));
    assert.ok(res.data.logs.some((log) => log.action === 'status_change_new_to_tracker'));
    assert.ok(res.data.logs.some((log) => log.action === 'soft_delete'));
    assert.ok(res.data.logs.some((log) => log.action === 'restore'));


    res = await request(baseUrl, '/api/nrp?tab=pending_tracker&page=1&size=1');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.items.length, 1);
    assert.strictEqual(res.data.items[0].displayNumber, '200');
    assert.strictEqual(res.data.total, 1);
    assert.deepStrictEqual(res.data.filters, { tab: 'pending_tracker', query: '' });
    assert.ok(res.data.counts.pending_tracker >= 1);

    res = await request(baseUrl, '/api/nrp?tab=important&q=Особый&page=1&size=5');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.items.some((item) => item.displayNumber === '201'));
    assert.strictEqual(res.data.filters.query, 'Особый');

    res = await request(baseUrl, '/api/nrp?tab=warehouse&page=1&size=5');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.items.some((item) => item.displayNumber === '203'));
    assert.strictEqual(res.data.filters.tab, 'warehouse');
    assert.ok(res.data.counts.warehouse >= 1);

    res = await request(baseUrl, '/api/nrp/bulk/status', { method: 'POST', body: { displayNumbers: ['200', '201', '201'], processingStatus: 'warehouse' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.updated, 2);
    assert.strictEqual(records.get('200').processing_status, 'warehouse');
    assert.strictEqual(records.get('201').processing_status, 'warehouse');
    assert.ok(auditLogs.some((log) => log.action === 'bulk_status_warehouse'));

    res = await request(baseUrl, '/api/nrp/bulk/status', { method: 'POST', body: { displayNumbers: ['200'], processingStatus: 'new' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(records.get('200').processing_status, 'new');

    res = await request(baseUrl, '/api/nrp/bulk/status', { method: 'POST', body: { displayNumbers: ['200'], processingStatus: 'forbidden' } });
    assert.strictEqual(res.status, 400);

    res = await request(baseUrl, '/api/nrp?tab=online&page=1&size=20');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.items.some((item) => item.displayNumber === '123' && item.onlineStatus === 'ok'));
    assert.ok(!res.data.items.some((item) => item.displayNumber === '124'));
    assert.ok(res.data.items.every((item) => item.onlineStatus === 'ok'));
    assert.strictEqual(res.data.onlineChecked, 7);
    assert.ok(!Object.prototype.hasOwnProperty.call(res.data.filters, 'category'));
    assert.strictEqual(res.data.counts.online, 1);
    assert.strictEqual(res.data.filters.tab, 'online');
  } finally {
    if (originalVendingsCsv) fs.writeFileSync(vendingsCsvPath, originalVendingsCsv);
    else if (fs.existsSync(vendingsCsvPath)) fs.unlinkSync(vendingsCsvPath);
    server.close();
  }
})().then(() => {
  console.log('nrpApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
