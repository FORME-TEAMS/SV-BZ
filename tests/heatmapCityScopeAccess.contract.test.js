process.env.DB_ENABLED = 'false';
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { getObservabilitySnapshot } = require('../services/observability');
const heatmapRouter = require('../routes/heatmap');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function requestJson(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

function tracksForbiddenCity(filePath) {
  return String(filePath || '').split(path.sep).includes('spb');
}

(async () => {
  const forbiddenFsAccess = [];
  const originals = {
    existsSync: fs.existsSync,
    readdirSync: fs.readdirSync,
    statSync: fs.statSync,
    readFileSync: fs.readFileSync,
    writeFileSync: fs.writeFileSync,
    mkdirSync: fs.mkdirSync
  };
  for (const method of Object.keys(originals)) {
    fs[method] = function patchedFsMethod(targetPath, ...args) {
      if (tracksForbiddenCity(targetPath)) forbiddenFsAccess.push({ method, targetPath: String(targetPath) });
      return originals[method].call(this, targetPath, ...args);
    };
  }

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.authUser = { login: 'heatmap-msk-manager', role: 'manager', cityScope: ['Москва'] };
    next();
  });
  app.use('/api/heatmap', heatmapRouter);

  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const forbiddenCity = encodeURIComponent('Санкт-Петербург');
    for (const route of ['/api/heatmap/files', '/api/heatmap/polygons', '/api/heatmap/operations']) {
      const res = await requestJson(baseUrl, `${route}?city=${forbiddenCity}`);
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);
    }

    const form = new FormData();
    form.set('city', 'Санкт-Петербург');
    form.set('operations', new Blob(['дата;номер аппарата;город\n2026-05-10;1001;Санкт-Петербург\n'], { type: 'text/csv' }), 'operations.csv');
    const uploadRes = await requestJson(baseUrl, '/api/heatmap/upload', { method: 'POST', body: form });
    assert.strictEqual(uploadRes.status, 403);
    assert.match(uploadRes.data.error, /Нет доступа/);

    assert.deepStrictEqual(forbiddenFsAccess, []);
    const snapshot = getObservabilitySnapshot();
    assert.strictEqual(snapshot.cityScopeDeniedByTarget['heatmap|/operations|Санкт-Петербург'], 1);
    assert.strictEqual(snapshot.cityScopeDeniedByTarget['heatmap|/upload|Санкт-Петербург'], 1);
  } finally {
    server.close();
    Object.assign(fs, originals);
  }
  console.log('heatmapCityScopeAccess.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
