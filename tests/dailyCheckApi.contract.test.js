process.env.DB_ENABLED = 'false';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const { getObservabilitySnapshot } = require('../services/observability');
const dailyCheckRouter = require('../routes/dailyCheck');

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-check-api-'));
  const polygonsDir = path.join(dir, 'poligons');
  const mskDir = path.join(dir, 'msk');
  const mskPolygonsDir = path.join(mskDir, 'polygons');
  fs.mkdirSync(polygonsDir, { recursive: true });
  fs.mkdirSync(mskPolygonsDir, { recursive: true });
  fs.writeFileSync(path.join(mskPolygonsDir, 'zone.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  fs.writeFileSync(path.join(mskPolygonsDir, 'zone-2.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[38,56],[38,57],[39,57],[39,56],[38,56]]] }, properties: {} }));
  fs.writeFileSync(path.join(mskDir, 'vendings_map_export_ru.csv'), 'PlaceName;DisplayNumber;Status;CellsTotal;FreeCellsCount;LocationLatitude;LocationLongitude\nТочка;4001;ok;48;12;55.5;37.5\nНе пополнять;4002;ok;48;9;55.6;37.6\nНе отвечает;4003;not_responding;48;12;55.7;37.7\nТочка 2;5001;ok;24;4;56.5;38.5\n');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.authUser = { login: 'daily-msk-manager', role: 'manager', cityScope: ['Москва'] };
    next();
  });
  app.locals.dailyCheckDataDir = dir;
  app.locals.dailyCheckPolygonsDir = path.join(dir, 'polygons');
  app.locals.dailyCheckStatePath = path.join(dir, 'daily-check-state.json');
  app.locals.dailyCheckConfigPath = path.join(dir, 'daily-check-config.json');
  app.use('/api/daily-check', dailyCheckRouter);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/daily-check/polygons');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.polygons, ['zone-2.geojson', 'zone.geojson']);
    res = await request(baseUrl, '/api/daily-check/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selectedPolygons: ['zone.geojson'], active: true }) });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.success, true);
    res = await request(baseUrl, '/api/daily-check/config');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.config.selectedPolygons, ['zone.geojson']);
    res = await request(baseUrl, '/api/daily-check/collect', { method: 'POST' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.result.stats.selectedPolygons, 2);
    assert.strictEqual(res.data.result.stats.totalInPolygons, 2);
    assert.strictEqual(res.data.result.stats.pending, 2);
    assert.strictEqual(res.data.result.stats.outsidePolygons, 0);
    assert.deepStrictEqual(res.data.result.stats.byPolygon, [
      { polygon: 'zone-2.geojson', total: 1, pending: 1, withOperations: 0, added: 1, removedByOperations: 0 },
      { polygon: 'zone.geojson', total: 1, pending: 1, withOperations: 0, added: 1, removedByOperations: 0 }
    ]);
    assert.strictEqual(res.data.result.polygons.length, 2);
    assert.strictEqual(res.data.result.polygons[0].items[0].displayNumber, '5001');
    assert.strictEqual(res.data.result.polygons[0].items[0].lat, 56.5);
    assert.strictEqual(res.data.result.polygons[0].items[0].polygonSource, 'vendings_coordinates');
    res = await request(baseUrl, '/api/daily-check/report');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.items.length, 2);
    assert.strictEqual(res.data.polygons.length, 2);

    const forbiddenCity = encodeURIComponent('Санкт-Петербург');
    const forbiddenChecks = [
      ['/api/daily-check/polygons', 'GET'],
      ['/api/daily-check/config', 'GET'],
      ['/api/daily-check/report', 'GET'],
      ['/api/daily-check/collect', 'POST']
    ];
    for (const [route, method] of forbiddenChecks) {
      const beforeStateExists = fs.existsSync(path.join(dir, 'spb', 'daily-check-state.json'));
      const beforeConfigExists = fs.existsSync(path.join(dir, 'spb', 'daily-check-config.json'));
      res = await request(baseUrl, `${route}?city=${forbiddenCity}`, { method });
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);
      assert.strictEqual(fs.existsSync(path.join(dir, 'spb', 'daily-check-state.json')), beforeStateExists);
      assert.strictEqual(fs.existsSync(path.join(dir, 'spb', 'daily-check-config.json')), beforeConfigExists);
    }
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['daily-check|/collect|Санкт-Петербург'], 1);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['daily-check|/report|Санкт-Петербург'], 1);
  } finally {
    server.close();
  }
  console.log('dailyCheckApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
