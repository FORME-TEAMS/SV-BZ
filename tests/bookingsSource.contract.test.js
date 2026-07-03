process.env.DB_ENABLED = 'false';

const assert = require('assert');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bookingsRouter = require('../routes/bookings');
const { DEFAULT_WORKSHIFTS_DIR } = require('../services/workshiftsSource');
const { getObservabilitySnapshot } = require('../services/observability');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  return { status: response.status, data: await response.json() };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookings-source-'));
  const csv = path.join(dir, 'workshifts_2026_05_15.csv');
  fs.writeFileSync(csv, 'date;name\n');
  const app = express();
  app.locals.workshiftsDir = dir;
  app.use('/api/bookings', bookingsRouter);
  const server = await listen(app);
  try {
    const res = await request(`http://127.0.0.1:${server.address().port}`, '/api/bookings/source');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.source, 'local');
    assert.strictEqual(res.data.file.name, 'workshifts_2026_05_15.csv');
    assert.strictEqual(res.data.file.exists, true);
    assert.ok(!String(res.data.file.path || '').toLowerCase().includes('downloads'));

    let zones = await request(`http://127.0.0.1:${server.address().port}`, '/api/bookings/schedule/zones?roleType=engineer');
    assert.strictEqual(zones.status, 200);
    assert.ok(zones.data.length > 0);
    assert.ok(zones.data.every((zone) => zone.city === 'Москва'));

    zones = await request(`http://127.0.0.1:${server.address().port}`, '/api/bookings/schedule/zones?roleType=engineer&city=Санкт-Петербург');
    assert.strictEqual(zones.status, 403);
    assert.match(zones.data.error, /городу/);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const dataBackedApp = express();
  const dataCsv = path.join(DEFAULT_WORKSHIFTS_DIR, `workshifts_2099_01_01_${process.pid}.csv`);
  fs.writeFileSync(dataCsv, 'date;name\n');
  dataBackedApp.use('/api/bookings', bookingsRouter);
  const dataBackedServer = await listen(dataBackedApp);
  try {
    const dataSource = await request(`http://127.0.0.1:${dataBackedServer.address().port}`, '/api/bookings/source');
    assert.strictEqual(dataSource.status, 200);
    assert.strictEqual(dataSource.data.source, 'local');
    assert.strictEqual(dataSource.data.file.name, path.basename(dataCsv));
    assert.strictEqual(path.dirname(dataSource.data.file.path), path.resolve(DEFAULT_WORKSHIFTS_DIR));
  } finally {
    dataBackedServer.close();
    fs.rmSync(dataCsv, { force: true });
  }

  const globalApp = express();
  globalApp.use((req, _res, next) => { req.authUser = { login: 'admin', role: 'admin', cityScope: [] }; next(); });
  globalApp.use('/api/bookings', bookingsRouter);
  const globalServer = await listen(globalApp);
  try {
    const zones = await request(`http://127.0.0.1:${globalServer.address().port}`, '/api/bookings/schedule/zones?roleType=engineer&city=Санкт-Петербург');
    assert.strictEqual(zones.status, 200);
    assert.deepStrictEqual(zones.data, []);
  } finally {
    globalServer.close();
  }

  const deniedByTargetBeforeScoped = { ...getObservabilitySnapshot().cityScopeDeniedByTarget };

  const scopedApp = express();
  scopedApp.use(express.json());
  scopedApp.use((req, _res, next) => { req.authUser = { login: 'msk', role: 'admin', cityScope: ['Москва'] }; next(); });
  scopedApp.use('/api/bookings', bookingsRouter);
  const scopedServer = await listen(scopedApp);
  try {
    const scopedBaseUrl = `http://127.0.0.1:${scopedServer.address().port}`;
    const sourceFsAccess = [];
    const originalFs = { existsSync: fs.existsSync, readdirSync: fs.readdirSync, statSync: fs.statSync, readFileSync: fs.readFileSync };
    const trackSourcePath = (method, targetPath) => {
      const normalized = String(targetPath || '');
      if (normalized === dir || normalized.startsWith(`${dir}${path.sep}`)) sourceFsAccess.push(`${method}:${normalized}`);
    };
    for (const method of Object.keys(originalFs)) {
      fs[method] = (...args) => {
        trackSourcePath(method, args[0]);
        return originalFs[method](...args);
      };
    }
    try {
      let denied = await request(scopedBaseUrl, '/api/bookings/source?city=Санкт-Петербург');
      assert.strictEqual(denied.status, 403);
      assert.match(denied.data.error, /городу/);

      denied = await request(scopedBaseUrl, '/api/bookings/schedule/zones?roleType=engineer&city=Санкт-Петербург');
      assert.strictEqual(denied.status, 403);
      assert.match(denied.data.error, /городу/);

      denied = await request(scopedBaseUrl, '/api/bookings/schedule/zones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'КУР_СПБ_Центр', roleType: 'courier', city: 'Санкт-Петербург' }) });
      assert.strictEqual(denied.status, 403);
      assert.match(denied.data.error, /городу/);
    } finally {
      Object.assign(fs, originalFs);
    }
    assert.deepStrictEqual(sourceFsAccess, []);

    const observability = getObservabilitySnapshot();
    assert.strictEqual((observability.cityScopeDeniedByTarget['bookings|/source|Санкт-Петербург'] || 0) - (deniedByTargetBeforeScoped['bookings|/source|Санкт-Петербург'] || 0), 1);
    assert.strictEqual((observability.cityScopeDeniedByTarget['bookings|/schedule/zones|Санкт-Петербург'] || 0) - (deniedByTargetBeforeScoped['bookings|/schedule/zones|Санкт-Петербург'] || 0), 2);
  } finally {
    scopedServer.close();
  }
  console.log('bookingsSource.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
