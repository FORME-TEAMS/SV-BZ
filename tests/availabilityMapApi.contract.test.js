const assert = require('assert');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { getObservabilitySnapshot } = require('../services/observability');
const availabilityMapRouter = require('../routes/availabilityMap');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  const app = express();
  app.use((req, _res, next) => { req.authUser = { login: 'tester', role: 'manager', cityScope: ['Москва'] }; next(); });
  app.use('/api/availability-map', availabilityMapRouter);
  const server = await listen(app);
  try {
    let res = await request(`http://127.0.0.1:${server.address().port}`, '/api/availability-map/criteria');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.rules.some((rule) => rule.totalCells === 48 && rule.refillEmpty === 10 && rule.roundedSlaAtRule === 80));

    res = await request(`http://127.0.0.1:${server.address().port}`, '/api/availability-map/polygons');
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.data.polygons));

    const form = new FormData();
    form.append('file', new Blob(['LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Город\n55.75;37.61;48;10;Москва\n59.93;30.31;8;2;Санкт-Петербург'], { type: 'text/csv' }), 'availability.csv');
    res = await request(`http://127.0.0.1:${server.address().port}`, '/api/availability-map/preview', { method: 'POST', body: form });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.parsedPoints, 1);
    assert.strictEqual(res.data.points[0].status, 'blue');
    assert.strictEqual(res.data.cityStats.filteredByCity, 1);
    assert.strictEqual(res.data.cityStats.totalRows, 2);

    const forbiddenFsAccess = [];
    const originalExistsSync = fs.existsSync;
    const originalReaddirSync = fs.readdirSync;
    const originalReadFileSync = fs.readFileSync;
    const originalStatSync = fs.statSync;
    const trackForbiddenPath = (method, targetPath) => {
      if (String(targetPath || '').split(path.sep).includes('spb')) forbiddenFsAccess.push({ method, targetPath: String(targetPath) });
    };
    fs.existsSync = function patchedExistsSync(targetPath, ...args) { trackForbiddenPath('existsSync', targetPath); return originalExistsSync.call(this, targetPath, ...args); };
    fs.readdirSync = function patchedReaddirSync(targetPath, ...args) { trackForbiddenPath('readdirSync', targetPath); return originalReaddirSync.call(this, targetPath, ...args); };
    fs.readFileSync = function patchedReadFileSync(targetPath, ...args) { trackForbiddenPath('readFileSync', targetPath); return originalReadFileSync.call(this, targetPath, ...args); };
    fs.statSync = function patchedStatSync(targetPath, ...args) { trackForbiddenPath('statSync', targetPath); return originalStatSync.call(this, targetPath, ...args); };
    try {
      res = await request(`http://127.0.0.1:${server.address().port}`, `/api/availability-map/polygons?city=${encodeURIComponent('Санкт-Петербург')}`);
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);

      const forbiddenForm = new FormData();
      forbiddenForm.append('file', new Blob(['LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Город\n55.75;37.61;48;10;Москва'], { type: 'text/csv' }), 'availability.csv');
      forbiddenForm.append('city', 'Санкт-Петербург');
      res = await request(`http://127.0.0.1:${server.address().port}`, '/api/availability-map/preview', { method: 'POST', body: forbiddenForm });
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);
      assert.deepStrictEqual(forbiddenFsAccess, []);
      const snapshot = getObservabilitySnapshot();
      assert.strictEqual(snapshot.cityScopeDeniedByTarget['availability-map|/polygons|Санкт-Петербург'], 1);
      assert.strictEqual(snapshot.cityScopeDeniedByTarget['availability-map|/preview|Санкт-Петербург'], 1);
    } finally {
      fs.existsSync = originalExistsSync;
      fs.readdirSync = originalReaddirSync;
      fs.readFileSync = originalReadFileSync;
      fs.statSync = originalStatSync;
    }

    const debugForm = new FormData();
    debugForm.append('file', new Blob(['LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Город\n59.93;30.31;8;2;Санкт-Петербург'], { type: 'text/csv' }), 'availability.csv');
    debugForm.append('debug', 'true');
    res = await request(`http://127.0.0.1:${server.address().port}`, '/api/availability-map/preview', { method: 'POST', body: debugForm });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.parsedPoints, 0);
    assert.ok(res.data.debug && res.data.debug.skippedReasonStats);

  } finally {
    server.close();
  }

  const allCitiesApp = express();
  allCitiesApp.use((req, _res, next) => { req.authUser = { login: 'admin', role: 'admin', cityScope: [] }; next(); });
  allCitiesApp.use('/api/availability-map', availabilityMapRouter);
  const allCitiesServer = await listen(allCitiesApp);
  try {
    const allCitiesBaseUrl = `http://127.0.0.1:${allCitiesServer.address().port}`;
    let res = await request(allCitiesBaseUrl, '/api/availability-map/polygons');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.allCities, true);
    assert.deepStrictEqual(res.data.polygons, []);

    const form = new FormData();
    form.append('file', new Blob(['LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Город\n55.75;37.61;48;10;Москва\n59.93;30.31;8;2;Санкт-Петербург'], { type: 'text/csv' }), 'availability.csv');
    res = await request(allCitiesBaseUrl, '/api/availability-map/preview', { method: 'POST', body: form });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.allCities, true);
    assert.strictEqual(res.data.parsedPoints, 2);
    assert.strictEqual(res.data.cityStats.filteredByCity, 0);
  } finally {
    allCitiesServer.close();
  }
  console.log('availabilityMapApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
