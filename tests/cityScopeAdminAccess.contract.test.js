const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'city-scope-admin-'));
process.env.CITY_DIRECTORY_PATH = path.join(dir, 'cities.json');
fs.writeFileSync(process.env.CITY_DIRECTORY_PATH, JSON.stringify({
  cities: [
    { key: 'moscow', name: 'Москва', folderCode: 'msk', isActive: true },
    { key: 'kazan', name: 'Казань', folderCode: 'kazan', aliases: ['kzn'], isActive: true },
    { key: 'spb', name: 'Санкт-Петербург', folderCode: 'spb', isActive: false }
  ]
}));

const tasksRouter = require('../routes/tasks');

function createApp(authUser) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.authUser = authUser;
    next();
  });
  app.use('/api/tasks', tasksRouter);
  return app;
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(server, route) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  const unrestrictedAdmin = await listen(createApp({ login: 'root', role: 'admin', cityScope: [] }));
  try {
    const res = await request(unrestrictedAdmin, '/api/tasks/meta');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.cities.sort(), ['Казань', 'Москва', 'Сочи'].sort());
    assert.deepStrictEqual(res.data.allCities.sort(), ['Казань', 'Москва', 'Сочи'].sort());
    assert.deepStrictEqual(res.data.cityScope, []);
    assert.strictEqual(res.data.cityScopeLabel, 'Все города');
  } finally {
    unrestrictedAdmin.close();
  }

  const scopedAdmin = await listen(createApp({ login: 'kazan-admin', role: 'admin', cityScope: ['Казань'] }));
  try {
    const res = await request(scopedAdmin, '/api/tasks/meta');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.cities, ['Казань']);
    assert.deepStrictEqual(res.data.allCities, ['Казань']);
    assert.deepStrictEqual(res.data.cityScope, ['Казань']);
    assert.strictEqual(res.data.cityScopeLabel, 'Казань');
  } finally {
    scopedAdmin.close();
  }

  console.log('cityScopeAdminAccess.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
