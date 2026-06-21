process.env.DB_ENABLED = 'false';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const router = require('../routes/streetWorkers');
const { getObservabilitySnapshot } = require('../services/observability');

function listen(app) { return new Promise((resolve) => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); }); }
async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}
async function textRequest(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  return { status: response.status, text: await response.text(), headers: response.headers };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'street-workers-api-'));
  const mskDir = path.join(dir, 'msk');
  fs.mkdirSync(mskDir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'vendings.csv'), [
    'DisplayNumber;PlaceName;Address;Status;LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Disconnections;UpdatedAt',
    '97896;Парк Горького;Москва;ok;55.729;37.603;48;12;[];2026-06-16T10:00:00+03:00',
    '91428;ВДНХ;Москва;not_responding;55.829;37.633;24;0;"[{""disconnection_time"":""2026-06-16T07:00:00+03:00""}]";2026-06-16T08:00:00+03:00'
  ].join('\n'));
  fs.writeFileSync(path.join(mskDir, 'vendings.csv'), [
    'DisplayNumber;PlaceName;Address;Status;LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Disconnections;UpdatedAt',
    '97896;Не должен использоваться;Москва;not_responding;55.729;37.603;48;0;[];2026-06-16T10:00:00+03:00'
  ].join('\n'));
  const app = express();
  app.use(express.json());
  app.locals.streetWorkersDataDir = dir;
  app.use((req, _res, next) => {
    req.authUser = { login: 'street-msk-manager', role: 'manager', cityScope: ['Москва'] };
    next();
  });
  app.use('/api/street-workers', router);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/street-workers/machines?city=Москва');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.cityScopeLabel, 'Москва');
    assert.strictEqual(res.data.cityFilter, 'Москва');
    assert.strictEqual(res.data.stats.total, 21);
    assert.ok(res.data.machines.some((machine) => machine.displayNumber === '97896' && machine.statusKind === 'online'));
    assert.ok(res.data.machines.some((machine) => machine.displayNumber === '97896' && machine.placeName === 'Парк Горького'));
    const offlineMachine = res.data.machines.find((machine) => machine.displayNumber === '91428');
    assert.strictEqual(offlineMachine.statusKind, 'offline');
    assert.strictEqual(offlineMachine.offlineSince, '2026-06-16T07:00:00+03:00');
    assert.ok(offlineMachine.offlineDurationLabel);
    assert.ok(res.data.machines.some((machine) => machine.displayNumber === '97896' && machine.source === 'default'));
    const csv = await textRequest(baseUrl, '/api/street-workers/machines/export.csv?city=Москва');
    assert.strictEqual(csv.status, 200);
    assert.match(csv.headers.get('content-type') || '', /text\/csv/);
    assert.ok(csv.text.includes('applied_city_scope;applied_city_filter;city;display_number'));
    assert.ok(csv.text.includes('offline_since;offline_duration'));
    assert.ok(csv.text.includes('Москва;Москва;Москва;97896;В сети'));
    res = await request(baseUrl, '/api/street-workers/machines/97896?city=Москва', { method: 'DELETE' });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /База данных недоступна/);
    res = await request(baseUrl, '/api/street-workers/machines', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ city: 'Москва', displayNumber: '12345' }) });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /База данных недоступна/);

    const forbiddenFsAccess = [];
    const originalFs = {
      existsSync: fs.existsSync,
      readdirSync: fs.readdirSync,
      readFileSync: fs.readFileSync,
      statSync: fs.statSync,
      writeFileSync: fs.writeFileSync,
      mkdirSync: fs.mkdirSync
    };
    const trackForbiddenPath = (method, targetPath) => {
      if (String(targetPath).includes(`${path.sep}spb${path.sep}`) || String(targetPath).endsWith(`${path.sep}spb`)) {
        forbiddenFsAccess.push(`${method}:${targetPath}`);
      }
    };
    for (const method of Object.keys(originalFs)) {
      fs[method] = (...args) => {
        trackForbiddenPath(method, args[0]);
        return originalFs[method](...args);
      };
    }
    try {
      res = await request(baseUrl, '/api/street-workers/machines?city=Санкт-Петербург');
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);

      const forbiddenCsv = await textRequest(baseUrl, '/api/street-workers/machines/export.csv?city=Санкт-Петербург');
      assert.strictEqual(forbiddenCsv.status, 403);

      res = await request(baseUrl, '/api/street-workers/machines', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ city: 'Санкт-Петербург', displayNumber: '12345' }) });
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);

      res = await request(baseUrl, '/api/street-workers/machines/12345?city=Санкт-Петербург', { method: 'DELETE' });
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);
    } finally {
      Object.assign(fs, originalFs);
    }
    assert.deepStrictEqual(forbiddenFsAccess, []);

    const observability = getObservabilitySnapshot();
    assert.strictEqual(observability.cityScopeDeniedByTarget['street-workers|/machines|Санкт-Петербург'], 2);
    assert.strictEqual(observability.cityScopeDeniedByTarget['street-workers|/machines/export.csv|Санкт-Петербург'], 1);
    assert.strictEqual(observability.cityScopeDeniedByTarget['street-workers|/machines/:displayNumber|Санкт-Петербург'], 1);
  } finally { server.close(); }
  console.log('streetWorkersApi.contract.test.js passed');
})().catch((error) => { console.error(error); process.exit(1); });
