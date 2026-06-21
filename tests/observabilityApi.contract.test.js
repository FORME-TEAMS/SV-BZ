const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-observability-secret';
process.env.DB_ENABLED = 'false';
process.env.PORT = '0';

const dbPath = path.resolve(__dirname, '../services/db.js');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    getPool: async () => null,
    initDb: async () => false,
    hasConfig: () => false,
    runMigrations: async () => {},
    isDevFallbackEnabled: () => false,
  }
};

const { app } = require('../server');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data, headers: response.headers };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/health', { headers: { 'X-Request-Id': 'test-request-id' } });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-request-id'), 'test-request-id');
    assert.strictEqual(res.data.status, 'ok');
    assert.strictEqual(res.data.checks.app.ok, true);
    assert.strictEqual(res.data.checks.db.configured, false);
    assert.strictEqual(res.data.checks.filesystem.data.ok, true);
    assert.strictEqual(res.data.checks.filesystem.uploads.ok, true);
    assert.ok(Number(res.data.checks.migrations.files) >= 1);
    assert.deepStrictEqual(Object.keys(res.data.checks.observability.counters).sort(), ['auditWriteFailures', 'cityScopeDenied', 'cityScopeDeniedByTarget', 'csvUnknownCityRows', 'failedLogins', 'loginRateLimited'].sort());

    res = await request(baseUrl, '/ready');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.ready, true);

    res = await request(baseUrl, '/health', { headers: { 'X-Request-Id': 'x'.repeat(200) } });
    assert.strictEqual(res.status, 200);
    assert.notStrictEqual(res.headers.get('x-request-id'), 'x'.repeat(200));
    assert.match(res.headers.get('x-request-id'), /^[a-f0-9]{24}$/);
  } finally {
    server.close();
  }
})().then(() => {
  console.log('observabilityApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
