const assert = require('assert');
const path = require('path');
const express = require('express');
const { getObservabilitySnapshot } = require('../services/observability');

const dbModulePath = path.resolve(__dirname, '../services/db.js');
const auditLogs = [];
const queries = [];
let nextId = 10;

const consumables = [
  { id: 1, fio: 'Иван Иванов', item_name: 'Форма', quantity: 2, status: 'issued', city: 'Москва', created_at: '2026-05-15 10:00', updated_at: '2026-05-15 10:00' },
  { id: 5, fio: 'Питер Петров', item_name: 'Ключ', quantity: 1, status: 'issued', city: 'Санкт-Петербург', created_at: '2026-05-15 10:30', updated_at: '2026-05-15 10:30' }
];
const redList = [
  { id: 2, fio: 'Петр Петров', reason: 'Срыв смены', specialization: 'Курьер', indicator: 'warning', city: 'Москва', created_at: '2026-05-15 11:00', updated_at: '2026-05-15 11:00' },
  { id: 4, fio: 'Сергей Сергеев', reason: 'Опоздание', specialization: 'Курьер', indicator: 'warning', city: 'Санкт-Петербург', created_at: '2026-05-15 11:30', updated_at: '2026-05-15 11:30' }
];
const compensations = [
  { id: 3, compensation_date: '2026-05-15', fio: 'Анна Аннова', reason: 'Чеки', specialization: 'Курьер', amount: 150.5, city: 'Москва', created_at: '2026-05-15 12:00', updated_at: '2026-05-15 12:00' },
  { id: 6, compensation_date: '2026-05-15', fio: 'Питер Компенсация', reason: 'QR', specialization: 'Курьер', amount: 300, city: 'Санкт-Петербург', created_at: '2026-05-15 12:30', updated_at: '2026-05-15 12:30' }
];

function hasWhereParam(row, params) {
  return params.every((param) => {
    const value = String(param).replace(/%/g, '');
    if (!value) return true;
    return Object.values(row).some((field) => String(field).includes(value));
  });
}

function findById(rows, id) {
  return rows.find((row) => Number(row.id) === Number(id));
}

const fakePool = {
  async query(sql, params = []) {
    const normalized = String(sql).replace(/\s+/g, ' ').trim();
    queries.push({ sql: normalized, params });

    if (/SHOW COLUMNS FROM audit_logs/i.test(normalized)) return [[{ Field: 'changes_json' }], []];
    if (/SHOW COLUMNS FROM red_list_performers LIKE 'city'/i.test(normalized)) return [[{ Field: 'city' }], []];
    if (/SHOW COLUMNS FROM consumables_records LIKE 'city'/i.test(normalized)) return [[{ Field: 'city' }], []];
    if (/SHOW COLUMNS FROM compensations LIKE 'city'/i.test(normalized)) return [[{ Field: 'city' }], []];
    if (/SHOW INDEX FROM/i.test(normalized)) return [[{ Key_name: 'idx_compensations_date_fio_reason' }], []];
    if (/CREATE TABLE IF NOT EXISTS|ALTER TABLE audit_logs|ALTER TABLE red_list_performers|ALTER TABLE consumables_records|ALTER TABLE compensations|CREATE INDEX idx_compensations_date_fio_reason/i.test(normalized)) return [[], []];
    if (/INSERT INTO audit_logs/i.test(normalized)) {
      auditLogs.push({ entityType: params[0], entityId: params[1], action: params[2], createdBy: params[3] });
      return [{ affectedRows: 1, insertId: auditLogs.length }];
    }

    if (/SELECT id, fio, item_name, quantity, status, city, created_at, updated_at FROM consumables_records WHERE id = \?/i.test(normalized)) {
      return [[findById(consumables, params[0])].filter(Boolean)];
    }
    if (/SELECT id, fio, item_name, quantity, status, city, created_at, updated_at FROM consumables_records/i.test(normalized)) {
      return [consumables.filter((row) => hasWhereParam(row, params))];
    }
    if (/INSERT INTO consumables_records/i.test(normalized)) {
      const row = { id: ++nextId, fio: params[0], item_name: params[1], quantity: params[2], status: params[3], city: params[4], created_at: '2026-05-15 13:00', updated_at: '2026-05-15 13:00' };
      consumables.unshift(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }
    if (/UPDATE consumables_records SET fio/i.test(normalized)) {
      const row = findById(consumables, params[5]);
      if (!row) return [{ affectedRows: 0 }];
      Object.assign(row, { fio: params[0], item_name: params[1], quantity: params[2], status: params[3], city: params[4] });
      return [{ affectedRows: 1 }];
    }
    if (/UPDATE consumables_records SET status/i.test(normalized)) {
      const row = findById(consumables, params[1]);
      if (!row) return [{ affectedRows: 0 }];
      row.status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (/DELETE FROM consumables_records/i.test(normalized)) {
      const index = consumables.findIndex((row) => Number(row.id) === Number(params[0]));
      if (index < 0) return [{ affectedRows: 0 }];
      consumables.splice(index, 1);
      return [{ affectedRows: 1 }];
    }

    if (/SELECT id, fio, reason, specialization, indicator, city, created_at, updated_at FROM red_list_performers WHERE id = \?/i.test(normalized)) {
      return [[findById(redList, params[0])].filter(Boolean)];
    }
    if (/SELECT id, fio, reason, specialization, indicator, city, created_at, updated_at FROM red_list_performers/i.test(normalized)) {
      return [redList.filter((row) => hasWhereParam(row, params))];
    }
    if (/INSERT INTO red_list_performers/i.test(normalized)) {
      const row = { id: ++nextId, fio: params[0], reason: params[1], specialization: params[2], indicator: params[3], city: params[4], created_at: '2026-05-15 14:00', updated_at: '2026-05-15 14:00' };
      redList.unshift(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }
    if (/UPDATE red_list_performers SET fio/i.test(normalized)) {
      const row = findById(redList, params[5]);
      if (!row) return [{ affectedRows: 0 }];
      Object.assign(row, { fio: params[0], reason: params[1], specialization: params[2], indicator: params[3], city: params[4] });
      return [{ affectedRows: 1 }];
    }
    if (/UPDATE red_list_performers SET indicator/i.test(normalized)) {
      const row = findById(redList, params[1]);
      if (!row) return [{ affectedRows: 0 }];
      row.indicator = params[0];
      return [{ affectedRows: 1 }];
    }
    if (/DELETE FROM red_list_performers/i.test(normalized)) {
      const index = redList.findIndex((row) => Number(row.id) === Number(params[0]));
      if (index < 0) return [{ affectedRows: 0 }];
      redList.splice(index, 1);
      return [{ affectedRows: 1 }];
    }

    if (/SELECT id, compensation_date, fio, reason, specialization, amount, city, created_at, updated_at FROM compensations WHERE id = \?/i.test(normalized)) {
      return [[findById(compensations, params[0])].filter(Boolean)];
    }
    if (/FROM compensations c/i.test(normalized)) {
      return [compensations.filter((row) => hasWhereParam(row, params)).map((row) => ({ ...row, created_by: 'contract-manager' }))];
    }
    if (/SELECT id, compensation_date, fio, reason, specialization, amount, city, created_at, updated_at FROM compensations/i.test(normalized)) {
      return [compensations.filter((row) => hasWhereParam(row, params))];
    }
    if (/SELECT fio, specialization, city, SUM\(amount\)/i.test(normalized)) return [compensations.filter((row) => hasWhereParam(row, params)).map((row) => ({ fio: row.fio, specialization: row.specialization, city: row.city, total_amount: row.amount, last_date: row.compensation_date }))];
    if (/INSERT INTO compensations/i.test(normalized)) {
      const row = { id: ++nextId, compensation_date: params[0], fio: params[1], reason: params[2], specialization: params[3], amount: params[4], city: params[5], created_at: '2026-05-15 15:00', updated_at: '2026-05-15 15:00' };
      compensations.unshift(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }
    if (/DELETE FROM compensations/i.test(normalized)) {
      const index = compensations.findIndex((row) => Number(row.id) === Number(params[0]));
      if (index < 0) return [{ affectedRows: 0 }];
      compensations.splice(index, 1);
      return [{ affectedRows: 1 }];
    }

    throw new Error(`Unexpected SQL in financeOpsApi.contract.test.js: ${normalized}`);
  }
};

require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: { getPool: async () => fakePool, isDevFallbackEnabled: () => false }
};

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.authUser = req.headers['x-test-all-cities']
    ? { login: 'contract-admin', role: 'admin', cityScope: [] }
    : { login: 'contract-manager', role: 'manager', cityScope: ['Москва'] };
  next();
});
app.use('/api/consumables', require('../routes/consumables'));
app.use('/api/red-list', require('../routes/redList'));
app.use('/api/compensations', require('../routes/compensations'));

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
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, ok: response.ok, data, headers: response.headers };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/api/consumables/export.csv?status=issued');
    assert.strictEqual(res.status, 200);
    assert.match(res.data, /applied_city_scope;applied_city_filter;ФИО;Город;Количество;Что выдано;Статус;Дата выдачи/);
    assert.match(res.data, /Москва;;Иван Иванов;Москва;2;Форма;Выдано/);
    assert.match(res.headers.get('content-disposition'), /consumables\.csv/);
    assert.ok(auditLogs.some((log) => log.entityType === 'consumable' && log.action === 'export_csv'));

    res = await request(baseUrl, '/api/consumables/meta');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.cityScope, ['Москва']);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');
    assert.strictEqual(res.data.cityFilter, '');

    res = await request(baseUrl, '/api/consumables');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.every((record) => record.city === 'Москва'));

    res = await request(baseUrl, '/api/consumables', { headers: { 'x-test-all-cities': '1' } });
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.some((record) => record.city === 'Санкт-Петербург'));

    res = await request(baseUrl, '/api/consumables?city=Санкт-Петербург');
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /городу/);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['consumables|/|Санкт-Петербург'], 1);
    const consumablesQueriesBeforeForbiddenCreate = queries.length;
    res = await request(baseUrl, '/api/consumables', { method: 'POST', body: { fio: 'Чужой', itemName: 'Ключ', quantity: 1, city: 'Санкт-Петербург', status: 'issued' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(queries.length, consumablesQueriesBeforeForbiddenCreate);

    res = await request(baseUrl, '/api/consumables', { method: 'POST', body: { fio: 'Новый', itemName: 'Ключ', quantity: '1,5', city: 'Москва', status: 'issued' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.fio, 'Новый');
    assert.ok(auditLogs.some((log) => log.entityType === 'consumable' && log.action === 'create'));

    res = await request(baseUrl, `/api/consumables/${res.data.record.id}/status`, { method: 'PATCH', body: { status: 'not_returned' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.status, 'not_returned');
    assert.ok(auditLogs.some((log) => log.entityType === 'consumable' && log.action === 'status_change'));

    res = await request(baseUrl, '/api/red-list');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.every((record) => record.city === 'Москва'));

    res = await request(baseUrl, '/api/red-list', { headers: { 'x-test-all-cities': '1' } });
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.some((record) => record.city === 'Санкт-Петербург'));

    res = await request(baseUrl, '/api/red-list?city=Санкт-Петербург');
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /городу/);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['red-list|/|Санкт-Петербург'], 1);
    const redListQueriesBeforeForbiddenCreate = queries.length;
    res = await request(baseUrl, '/api/red-list', { method: 'POST', body: { fio: 'Чужой', reason: 'Опоздание', city: 'Санкт-Петербург', specialization: 'Курьер', indicator: 'warning' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(queries.length, redListQueriesBeforeForbiddenCreate);

    res = await request(baseUrl, '/api/red-list/export.csv?indicator=warning');
    assert.strictEqual(res.status, 200);
    assert.match(res.data, /applied_city_scope;applied_city_filter;ФИО;Город;Специализация;Причина;Категория/);
    assert.match(res.data, /Москва;;Петр Петров;Москва;Курьер;Срыв смены;warning/);
    assert.match(res.headers.get('content-disposition'), /red-list\.csv/);
    assert.ok(auditLogs.some((log) => log.entityType === 'red_list' && log.action === 'export_csv'));

    res = await request(baseUrl, '/api/red-list/meta');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.cityScope, ['Москва']);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');
    assert.strictEqual(res.data.cityFilter, '');

    res = await request(baseUrl, '/api/red-list', { method: 'POST', body: { fio: 'Опасный', reason: 'Грубость', city: 'Москва', specialization: 'Курьер', indicator: 'critical' } });
    assert.strictEqual(res.status, 200);
    const redId = res.data.record.id;
    assert.ok(auditLogs.some((log) => log.entityType === 'red_list' && log.action === 'create'));

    res = await request(baseUrl, `/api/red-list/${redId}/indicator`, { method: 'PATCH', body: { indicator: 'tolerable' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.indicator, 'tolerable');
    assert.ok(auditLogs.some((log) => log.entityType === 'red_list' && log.action === 'indicator_change'));

    res = await request(baseUrl, '/api/compensations/meta');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.reasons.includes('Обновление ПО'));
    assert.ok(res.data.specializations.includes('Супервайзер МСК'));
    assert.deepStrictEqual(res.data.cityScope, ['Москва']);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');

    res = await request(baseUrl, '/api/compensations/stats?from=2026-05-15&to=2026-05-15');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.days.every((day) => day.records.every((record) => record.city === 'Москва')));
    assert.deepStrictEqual(res.data.cityScope, ['Москва']);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');
    assert.strictEqual(res.data.cityFilter, '');

    res = await request(baseUrl, '/api/compensations/stats?from=2026-05-15&to=2026-05-15', { headers: { 'x-test-all-cities': '1' } });
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.days.some((day) => day.records.some((record) => record.city === 'Санкт-Петербург')));

    res = await request(baseUrl, '/api/compensations/stats?from=2026-05-15&to=2026-05-15&city=Санкт-Петербург');
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /городу/);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['compensations|/stats|Санкт-Петербург'], 1);
    const compensationsQueriesBeforeForbiddenCreate = queries.length;
    res = await request(baseUrl, '/api/compensations', { method: 'POST', body: { date: '2026-05-15', fio: 'Чужая компенсация', reason: 'QR', specialization: 'Курьер', city: 'Санкт-Петербург', amount: '100' } });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(queries.length, compensationsQueriesBeforeForbiddenCreate);

    res = await request(baseUrl, '/api/compensations/download?from=2026-05-15&to=2026-05-15');
    assert.strictEqual(res.status, 200);
    assert.match(res.data, /applied_city_scope;applied_city_filter;ФИО;Город;Роль;NRP/);
    assert.match(res.data, /Москва;;Анна Аннова;Москва;Курьер/);
    assert.match(res.data, /Обновление ПО/);
    assert.match(res.headers.get('content-disposition'), /compensations_2026-05-15\.csv/);
    assert.ok(auditLogs.some((log) => log.entityType === 'compensation' && log.action === 'export_csv'));

    res = await request(baseUrl, '/api/compensations', { method: 'POST', body: { date: '2026-05-15', fio: 'Компенсация', reason: 'Обновление ПО', specialization: 'Супервайзер МСК', city: 'Москва', amount: '250,25' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.record.reason, 'Обновление ПО');
    assert.strictEqual(res.data.record.specialization, 'Супервайзер МСК');
    const compId = res.data.record.id;
    assert.ok(auditLogs.some((log) => log.entityType === 'compensation' && log.action === 'create'));

    res = await request(baseUrl, `/api/compensations/${compId}`, { method: 'DELETE' });
    assert.strictEqual(res.status, 200);
    assert.ok(auditLogs.some((log) => log.entityType === 'compensation' && log.action === 'delete'));

    res = await request(baseUrl, '/api/consumables/9999', { method: 'DELETE' });
    assert.strictEqual(res.status, 404);
    assert.match(res.data.error, /не найдена/);

    assert.ok(queries.some((query) => /WHERE 1=1 AND status = \? AND city IN \(\?\)/i.test(query.sql)), 'consumables export should honor filters');
    assert.ok(queries.some((query) => /WHERE 1=1 AND indicator = \? AND city IN \(\?\)/i.test(query.sql)), 'red-list export should honor filters');
  } finally {
    server.close();
  }
})().then(() => {
  console.log('financeOpsApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
