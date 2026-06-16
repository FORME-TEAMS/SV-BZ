process.env.DB_ENABLED = 'false';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const router = require('../routes/polygonMachineFilter');

function listen(app) { return new Promise((resolve) => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); }); }
async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-machine-filter-api-'));
  const polygonsDir = path.join(dir, 'polygons');
  const mskDir = path.join(dir, 'msk');
  const mskPolygonsDir = path.join(mskDir, 'polygons');
  fs.mkdirSync(polygonsDir, { recursive: true });
  fs.mkdirSync(mskPolygonsDir, { recursive: true });
  fs.writeFileSync(path.join(mskPolygonsDir, 'zone.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  fs.writeFileSync(path.join(mskDir, 'vendings.csv'), 'DisplayNumber,PlaceName,Address,Status,LocationLatitude,LocationLongitude\n2001,Точка,Адрес,ok,55.5,37.5\n2002,Далеко,Адрес 2,ok,57,39\n');
  const app = express();
  app.locals.polygonMachineFilterDataDir = dir;
  app.locals.polygonMachineFilterPolygonsDir = polygonsDir;
  app.use('/api/polygon-machine-filter', router);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/polygon-machine-filter/polygons');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.polygons, ['zone.geojson']);
    const form = new FormData();
    form.append('polygons', 'zone.geojson');
    form.append('file', new Blob(['name,station_id\nOne,2001\nTwo,2002\nMissing,9999\n'], { type: 'text/csv' }), 'machines.csv');
    res = await request(baseUrl, '/api/polygon-machine-filter/filter', { method: 'POST', body: form });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.matchedCount, 1);
    assert.strictEqual(res.data.outsidePolygonCount, 1);
    assert.strictEqual(res.data.missingInVendingsCount, 1);
    assert.strictEqual(res.data.machines[0].displayNumber, '2001');
    assert.strictEqual(res.data.filteredRowsCount, 1);
    assert.ok(res.data.filteredCsv.includes('name,station_id'));
    assert.ok(res.data.filteredCsv.includes('One,2001'));
    assert.ok(!res.data.filteredCsv.includes('Two,2002'));
    assert.strictEqual(res.data.originalFileName, 'machines.csv');
  } finally { server.close(); }
  console.log('polygonMachineFilterApi.contract.test.js passed');
})().catch((error) => { console.error(error); process.exit(1); });
