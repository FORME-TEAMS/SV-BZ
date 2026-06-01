const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-basic-auth-secret';
delete process.env.BASIC_AUTH_ENABLED;
process.env.PORT = '0';

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');
const admin = { id: 1, login: 'admin', role: 'admin', isActive: true, sessionVersion: 1, permissions: { redList: true, csvExport: true, deleteRecords: true } };

require.cache[authServicePath] = {
  id: authServicePath,
  filename: authServicePath,
  loaded: true,
  exports: {
    findActiveUser: async () => null,
    verifyCredentials: async (login, password) => (login === 'admin' && password === 'password' ? admin : null),
    seedAuthUsersFromConfig: async () => {},
    changeOwnPassword: async () => true,
    canManageUsers: (user) => user?.role === 'admin',
    canMutateData: (user) => user?.role === 'admin' || user?.role === 'manager',
    canAccessModule: (user, moduleName) => Boolean(user?.permissions?.[moduleName]),
    canExportCsv: (user) => Boolean(user?.permissions?.csvExport),
    canDeleteRecords: (user) => Boolean(user?.permissions?.deleteRecords),
  }
};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async () => true } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };

const { app } = require('../server');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data, headers: response.headers };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const basic = Buffer.from('admin:password').toString('base64');
    let res = await request(baseUrl, '/api/red-list/meta', { headers: { Authorization: `Basic ${basic}` } });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.data.specializations));
    assert.ok(Array.isArray(res.data.indicators));

    const bad = Buffer.from('admin:wrong').toString('base64');
    res = await request(baseUrl, '/api/red-list/meta', { headers: { Authorization: `Basic ${bad}` } });
    assert.strictEqual(res.status, 401);
  } finally {
    server.close();
  }
})().then(() => {
  console.log('basicAuthApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
