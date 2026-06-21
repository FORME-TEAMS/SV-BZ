const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');
const { getObservabilitySnapshot } = require('../services/observability');

const dbModulePath = path.resolve(__dirname, '../services/db.js');
const queries = [];
const auditLogs = [];
const fakePool = {
  async query(sql, params = []) {
    queries.push({ sql: String(sql), params });
    if (/CREATE TABLE IF NOT EXISTS audit_logs/i.test(sql)) return [[], []];
    if (/SHOW COLUMNS FROM audit_logs/i.test(sql)) return [[{ Field: 'changes_json' }], []];
    if (/INSERT INTO audit_logs/i.test(sql)) { auditLogs.push({ entity_type: params[0], entity_id: params[1], action: params[2] }); return [{ affectedRows: 1, insertId: auditLogs.length }]; }
    if (/SELECT id, name FROM task_categories/i.test(sql)) return [[{ id: 7, name: 'Ремонт' }]];
    if (/SELECT id, display_number, status FROM tasks WHERE category_id = \?/i.test(sql)) return [[{ id: 11, display_number: 'A-001', status: 'Новая', city: params[1] || 'Москва' }]];
    if (/DELETE FROM tasks WHERE id IN/i.test(sql)) return [{ affectedRows: params.filter((value) => Number.isInteger(value)).length }];
    if (/FROM tasks t/i.test(sql)) {
      return [[{
        id: 11,
        display_number: 'A-001',
        place_name: 'Точка',
        address: 'Адрес',
        status: 'Новая',
        category_id: 7,
        category_name: 'Ремонт',
        city: 'Москва',
        created_at: '2026-05-15T00:00:00.000Z',
        updated_at: '2026-05-15T00:00:00.000Z'
      }]];
    }
    return [{ affectedRows: 1, insertId: 11 }];
  }
};

require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: { getPool: async () => fakePool }
};

const tasksRouter = require('../routes/tasks');
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.authUser = { login: 'tasks-msk-manager', role: 'manager', cityScope: ['Москва'] };
  next();
});
app.use('/api/tasks', tasksRouter);

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

async function request(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/api/tasks/statuses');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.statuses, ['Новая', 'В работе', 'Ожидание', 'Завершена']);

    res = await request(baseUrl, '/api/tasks/categories');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data, [{ id: 7, name: 'Ремонт' }]);

    res = await request(baseUrl, '/api/tasks/meta');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.cities.includes('Москва'));
    assert.deepStrictEqual(res.data.cityScope, ['Москва']);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');
    assert.strictEqual(res.data.cityFilter, '');

    res = await request(baseUrl, '/api/tasks');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data[0].display_number, 'A-001');
    assert.strictEqual(res.data[0].city, 'Москва');

    const templateResponse = await fetch(`${baseUrl}/api/tasks/template.csv`);
    assert.strictEqual(templateResponse.status, 200);
    const templateCsv = await templateResponse.text();
    assert.match(templateCsv, /Москва, улица 1/);
    assert.match(templateCsv, /;Москва$/);
    assert.doesNotMatch(templateCsv, /Санкт-Петербург/);

    res = await request(baseUrl, '/api/tasks', { method: 'POST', body: { displayNumber: '', placeName: 'Точка', status: 'Новая', categoryId: 7 } });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /displayNumber/);

    res = await request(baseUrl, '/api/tasks', { method: 'POST', body: { displayNumber: 'A-002', placeName: 'Точка 2', address: 'Адрес 2', status: 'Неизвестно', categoryId: 7 } });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /status должен быть одним из/);

    res = await request(baseUrl, '/api/tasks', { method: 'POST', body: { displayNumber: 'A-002', placeName: 'Точка 2', address: 'Адрес 2', status: 'Новая', categoryId: 7, city: 'Москва' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.success, true);
    assert.ok(res.data.id);
    assert.ok(queries.some((q) => /INSERT INTO tasks/i.test(q.sql) && q.params.includes('A-002') && q.params.includes('Москва')));
    assert.ok(auditLogs.some((log) => log.action === 'create'));

    res = await request(baseUrl, '/api/tasks/11', { method: 'PUT', body: { displayNumber: 'A-011', placeName: 'Точка 11', address: 'Адрес 11', status: 'В работе', categoryId: 7, city: 'Москва' } });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data, { success: true });
    assert.ok(queries.some((q) => /UPDATE tasks SET/i.test(q.sql) && q.params.includes(11)));
    assert.ok(auditLogs.some((log) => log.action === 'update'));

    res = await request(baseUrl, '/api/tasks/sync/by-category', { method: 'POST', body: { categoryId: 7, city: 'Москва' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.checked, 1);
    assert.strictEqual(res.data.city, 'Москва');
    assert.ok(auditLogs.some((log) => log.action === 'sync_by_category'));

    const queriesBeforeForbiddenSync = queries.length;
    res = await request(baseUrl, '/api/tasks/sync/by-category', { method: 'POST', body: { categoryId: 7, city: 'Санкт-Петербург' } });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /Нет доступа/);
    assert.strictEqual(queries.length, queriesBeforeForbiddenSync);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['tasks|/sync/by-category|Санкт-Петербург'], 1);

    res = await request(baseUrl, '/api/tasks/bulk', { method: 'DELETE', body: { ids: [] } });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(res.data.code, 'TASK_BULK_DELETE_VALIDATION_ERROR');

    res = await request(baseUrl, '/api/tasks/bulk', { method: 'DELETE', body: { ids: [11, '12', 11, 'bad'] } });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data, { success: true, requested: 2, deleted: 2 });
    assert.ok(queries.some((q) => /DELETE FROM tasks WHERE id IN/i.test(q.sql) && q.params.includes(11) && q.params.includes(12)));
    assert.ok(auditLogs.some((log) => log.action === 'bulk_delete'));

    res = await request(baseUrl, '/api/tasks/not-number', { method: 'DELETE' });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /id/);

    res = await request(baseUrl, '/api/tasks/11', { method: 'DELETE' });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data, { success: true });
    assert.ok(queries.some((q) => /DELETE FROM tasks WHERE id/i.test(q.sql) && q.params.includes(11)));
    assert.ok(auditLogs.some((log) => log.action === 'delete'));
  } finally {
    server.close();
  }
})().then(() => {
  console.log('tasksApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
