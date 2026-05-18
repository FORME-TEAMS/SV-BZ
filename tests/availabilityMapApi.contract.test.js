const assert = require('assert');
const express = require('express');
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
    form.append('file', new Blob(['lat;lon;Аппаратов / ячеек;Пустых;Город\n55.75;37.61;48;10;Москва\n59.93;30.31;8;2;Санкт-Петербург'], { type: 'text/csv' }), 'availability.csv');
    res = await request(`http://127.0.0.1:${server.address().port}`, '/api/availability-map/preview', { method: 'POST', body: form });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.parsedPoints, 1);
    assert.strictEqual(res.data.points[0].status, 'blue');
    assert.strictEqual(res.data.cityStats.filteredByCity, 1);
  } finally {
    server.close();
  }
  console.log('availabilityMapApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
