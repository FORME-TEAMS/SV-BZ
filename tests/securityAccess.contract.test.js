const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-security-secret';
process.env.BASIC_AUTH_ENABLED = 'false';
process.env.PORT = '0';

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');
const auditLogs = [];
const users = {
  viewer: { id: 2, login: 'viewer', role: 'viewer', isActive: true, sessionVersion: 3, permissions: { slots: true, redList: false, reportForms: false } },
  red: { id: 3, login: 'red', role: 'manager', isActive: true, sessionVersion: 5, permissions: { slots: true, redList: true, reportForms: false } },
  admin: { id: 1, login: 'admin', role: 'admin', isActive: true, sessionVersion: 1, permissions: { slots: true, redList: true, reportForms: true, csvExport: true, deleteRecords: true } },
};

require.cache[authServicePath] = {
  id: authServicePath,
  filename: authServicePath,
  loaded: true,
  exports: {
    findActiveUser: async (login) => users[login] || null,
    verifyCredentials: async () => users.admin,
    seedAuthUsersFromConfig: async () => {},
    changeOwnPassword: async () => true,
    canManageUsers: (user) => user?.role === 'admin',
    canMutateData: (user) => user?.role === 'admin' || user?.role === 'manager',
    canAccessModule: (user, moduleName) => Boolean(user?.permissions?.[moduleName]),
    canExportCsv: (user) => Boolean(user?.permissions?.csvExport),
    canDeleteRecords: (user) => Boolean(user?.permissions?.deleteRecords),
  }
};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async (record) => { auditLogs.push(record); return true; } } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };

const { app, signAuth, verifyAuthToken, moduleForPath } = require('../server');
const { isPublicApiPath, isPublicPageAsset, isActionAuthBypassPath } = require('../config/accessRoutes');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { raw: text }; }
  return { status: response.status, ok: response.ok, data, text, csp: response.headers.get('content-security-policy') || '' };
}

function cookieFor(user) {
  return `app_auth=${encodeURIComponent(signAuth(user))}`;
}

(async () => {
  assert.strictEqual(moduleForPath('/api/red-list'), 'redList');
  assert.strictEqual(moduleForPath('/red-list.html'), 'redList');
  assert.strictEqual(moduleForPath('/uploads/report-form/photo.jpg'), 'reportForms');
  assert.strictEqual(moduleForPath('/api/polygon-stats/public-map'), 'heatmap');
  assert.strictEqual(isPublicApiPath('/api/public/report-form/config'), true);
  assert.strictEqual(isPublicApiPath('/api/public/location-bookings/availability'), false);
  assert.strictEqual(isPublicApiPath('/api/polygon-stats/public-map'), true);
  assert.strictEqual(isPublicApiPath('/api/polygon-stats/polygons'), true);
  assert.strictEqual(isPublicApiPath('/api/tasks-map/tasks'), true);
  assert.strictEqual(isPublicPageAsset('/polygon-stats-map'), true);
  assert.strictEqual(isActionAuthBypassPath('/api/polygon-stats/public-map'), true);
  assert.strictEqual(isActionAuthBypassPath('/api/polygon-stats/polygons'), true);
  assert.strictEqual(isActionAuthBypassPath('/polygon-stats/polygons'), true);
  assert.strictEqual(isActionAuthBypassPath('/tasks-map/tasks'), true);
  const staleToken = signAuth(users.red);
  users.red.sessionVersion = 6;
  assert.strictEqual(await verifyAuthToken(staleToken), null);
  users.red.sessionVersion = 5;

  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/api/polygon-stats/polygons');
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.data.cities));
    assert.match(res.csp, /connect-src[^;]*https:\/\/api-maps\.yandex\.ru/);
    assert.match(res.csp, /connect-src[^;]*https:\/\/\*\.maps\.yandex\.net/);
    assert.match(res.csp, /worker-src[^;]*https:\/\/yastatic\.net/);
    assert.match(res.csp, /style-src[^;]*blob:/);
    assert.match(res.csp, /frame-src[^;]*'self'[^;]*https:\/\/api-maps\.yandex\.ru/);
    assert.match(res.csp, /child-src[^;]*'self'[^;]*https:\/\/api-maps\.yandex\.ru/);
    assert.match(res.csp, /connect-src[^;]*https:\/\/search-maps\.yandex\.ru/);
    assert.match(res.csp, /connect-src[^;]*https:\/\/api\.routing\.yandex\.net/);

    res = await request(baseUrl, '/api/red-list', { headers: { Cookie: cookieFor(users.viewer) } });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /Нет доступа/);

    res = await request(baseUrl, '/uploads/report-form/private.jpg', { headers: { Cookie: cookieFor(users.red) } });
    assert.strictEqual(res.status, 403);
    assert.match(res.text, /Нет доступа к файлу/);

    res = await request(baseUrl, '/api/red-list', {
      method: 'POST',
      headers: { Cookie: cookieFor(users.red), Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fio: 'Test', reason: 'CSRF', specialization: 'Courier' }),
    });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /CSRF/);
    assert.ok(auditLogs.some((log) => log.action === 'csrf_origin_blocked'));

    const basic = Buffer.from('admin:password').toString('base64');
    res = await request(baseUrl, '/api/red-list', { headers: { Authorization: `Basic ${basic}` } });
    assert.strictEqual(res.status, 401);
  } finally {
    server.close();
  }
})().then(() => {
  console.log('securityAccess.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
