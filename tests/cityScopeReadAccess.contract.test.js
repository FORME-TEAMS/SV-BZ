const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'city-scope-read-'));
process.env.CITY_DIRECTORY_PATH = path.join(dir, 'cities.json');
fs.writeFileSync(process.env.CITY_DIRECTORY_PATH, JSON.stringify({
  cities: [
    { key: 'moscow', name: 'Москва', folderCode: 'msk', isActive: true },
    { key: 'kazan', name: 'Казань', folderCode: 'kazan', aliases: ['kzn'], isActive: true }
  ]
}));

const dbModulePath = path.resolve(__dirname, '../services/db.js');
const queries = [];
const fakePool = {
  async query(sql, params = []) {
    const text = String(sql);
    queries.push({ sql: text, params });
    if (/FROM tasks t/i.test(text)) throw new Error('Forbidden city task rows must not be read');
    if (/SHOW COLUMNS FROM tasks LIKE 'city'/i.test(text)) return [[{ Field: 'city' }], []];
    if (/SHOW INDEX FROM tasks WHERE Key_name = 'idx_tasks_city'/i.test(text)) return [[{ Key_name: 'idx_tasks_city' }], []];
    return [[], []];
  }
};
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: { getPool: async () => fakePool }
};

const tasksRouter = require('../routes/tasks');
const { getObservabilitySnapshot } = require('../services/observability');
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  req.authUser = { login: 'msk-manager', role: 'manager', cityScope: ['Москва'] };
  next();
});
app.use('/api/tasks', tasksRouter);

function listen(appInstance) {
  return new Promise((resolve) => {
    const server = appInstance.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/tasks?city=Казань');
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /Нет доступа к выбранному городу/);
    assert.ok(!queries.some((query) => /FROM tasks t/i.test(query.sql)), 'forbidden Kazan rows should not be selected for Moscow manager');

    res = await request(baseUrl, '/api/tasks', {
      method: 'POST',
      body: { displayNumber: 'KZN-001', placeName: 'Казань точка', status: 'Новая', categoryId: 7, city: 'Казань' }
    });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /Нет доступа к выбранному городу/);
    assert.ok(!queries.some((query) => /INSERT INTO tasks/i.test(query.sql)), 'forbidden Kazan task should not be inserted by Moscow manager');

    res = await request(baseUrl, '/api/tasks/42', {
      method: 'PUT',
      body: { displayNumber: 'KZN-042', placeName: 'Казань точка 42', status: 'В работе', categoryId: 7, city: 'Казань' }
    });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /Нет доступа к выбранному городу/);
    assert.ok(!queries.some((query) => /UPDATE tasks SET/i.test(query.sql)), 'forbidden Kazan task should not be updated by Moscow manager');

    res = await request(baseUrl, '/api/tasks/export/filtered.csv?city=Казань');
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /Нет доступа к выбранному городу/);
    assert.ok(!queries.some((query) => /FROM tasks t\s+WHERE/i.test(query.sql)), 'forbidden Kazan rows should not be exported for Moscow manager');

    const counters = getObservabilitySnapshot();
    assert.ok(counters.cityScopeDenied >= 4, 'cityScopeDenied counter should include read/write/export denials');
    assert.ok(counters.cityScopeDeniedByTarget['tasks|/|Казань'] >= 2, 'tasks list/create denials should be counted by module/route/city');
    assert.ok(counters.cityScopeDeniedByTarget['tasks|/:id|Казань'] >= 1, 'tasks update denial should be counted by module/route/city');
    assert.ok(counters.cityScopeDeniedByTarget['tasks|/export/filtered.csv|Казань'] >= 1, 'tasks export denial should be counted by module/route/city');
  } finally {
    server.close();
  }
  console.log('cityScopeReadAccess.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
