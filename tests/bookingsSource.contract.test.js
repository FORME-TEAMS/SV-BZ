process.env.DB_ENABLED = 'false';

const assert = require('assert');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bookingsRouter = require('../routes/bookings');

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

  const scopedApp = express();
  scopedApp.use((req, _res, next) => { req.authUser = { login: 'msk', role: 'manager', cityScope: ['Москва'] }; next(); });
  scopedApp.use('/api/bookings', bookingsRouter);
  const scopedServer = await listen(scopedApp);
  try {
    const denied = await request(`http://127.0.0.1:${scopedServer.address().port}`, '/api/bookings/schedule/zones?roleType=engineer&city=Санкт-Петербург');
    assert.strictEqual(denied.status, 403);
    assert.match(denied.data.error, /городу/);
  } finally {
    scopedServer.close();
  }
  console.log('bookingsSource.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
