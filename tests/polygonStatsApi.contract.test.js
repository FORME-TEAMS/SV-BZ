const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const polygonStatsRouter = require('../routes/polygonStats');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-api-'));
  const polygonsDir = path.join(dir, 'polygons');
  fs.mkdirSync(polygonsDir, { recursive: true });
  fs.writeFileSync(path.join(polygonsDir, 'zone.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  fs.writeFileSync(path.join(dir, 'vendings.csv'), 'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent\n2001;Точка;8;4;ok;55.5;37.5;100\n');
  const app = express();
  app.locals.polygonStatsDataDir = dir;
  app.locals.polygonStatsPolygonsDir = polygonsDir;
  app.use('/api/polygon-stats', polygonStatsRouter);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/polygon-stats/polygons');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.polygons, ['zone.geojson']);
    res = await request(baseUrl, '/api/polygon-stats/summary?polygon=zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.stats.total, 1);
    assert.strictEqual(res.data.stats.fullPercent, 100);
  } finally {
    server.close();
  }
  console.log('polygonStatsApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
