const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-settings-secret';
process.env.BASIC_AUTH_ENABLED = 'false';
process.env.PORT = '0';

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');
const salarySettingsPath = path.resolve(__dirname, '../services/salarySettings.js');
const cityDirectoryPath = path.resolve(__dirname, '../services/cityDirectory.js');

const users = {
  viewer: { id: 2, login: 'viewer', role: 'viewer', isActive: true, sessionVersion: 1, permissions: { slots: true } },
  admin: { id: 1, login: 'admin', role: 'admin', isActive: true, sessionVersion: 1, permissions: { slots: true, csvExport: true, deleteRecords: true } },
};

require.cache[authServicePath] = {
  id: authServicePath, filename: authServicePath, loaded: true,
  exports: {
    findActiveUser: async (login) => users[login] || null,
    verifyCredentials: async () => users.admin,
    seedAuthUsersFromConfig: async () => {},
    changeOwnPassword: async () => true,
    listUsers: async () => [users.admin, users.viewer],
    createUser: async () => ({ id: 3, login: 'new', role: 'viewer', isActive: true }),
    updateUser: async () => ({ id: 2, login: 'viewer', role: 'viewer', isActive: true }),
    canManageUsers: (user) => user?.role === 'admin',
    canMutateData: (user) => user?.role === 'admin' || user?.role === 'manager',
    canAccessModule: (user) => Boolean(user?.permissions?.slots),
    canExportCsv: (user) => Boolean(user?.permissions?.csvExport),
    canDeleteRecords: (user) => Boolean(user?.permissions?.deleteRecords),
    ROLES: ['admin', 'manager', 'viewer'],
    PERMISSIONS: ['slots'],
    ROLE_PERMISSIONS: { admin: { slots: true }, viewer: { slots: true } },
  }
};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async () => true, listAuditLogs: async () => [] } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };
require.cache[salarySettingsPath] = { id: salarySettingsPath, filename: salarySettingsPath, loaded: true, exports: { getSalarySettings: async () => ({}), updateSalarySettings: async () => ({}) } };
require.cache[salarySettingsPath].exports.DEFAULT_SALARY_SETTINGS = {
  engineeringRate: 600, iotRate: 1000, moverRate: 200, courierRate: 85, moverFixedPay: 3000, moverFixedMin: 11, moverFixedMax: 15
};
require.cache[cityDirectoryPath] = { id: cityDirectoryPath, filename: cityDirectoryPath, loaded: true, exports: { listCities: () => [{ name: 'Москва', isActive: true, folderCode: 'msk' }], cityFolderCode: () => 'msk', resolveCity: (city) => city || 'Москва' } };

const { app, signAuth } = require('../server');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function cookieFor(user) {
  return `app_auth=${encodeURIComponent(signAuth(user))}`;
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { raw: text }; }
  return { status: response.status, data };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/api/settings/users', { headers: { Cookie: cookieFor(users.viewer) } });
    assert.strictEqual(res.status, 403);
    assert.match(res.data.error, /администратора/i);

    res = await request(baseUrl, '/api/settings/users', { headers: { Cookie: cookieFor(users.admin) } });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.data.users));

    res = await request(baseUrl, '/api/settings/audit', { headers: { Cookie: cookieFor(users.viewer) } });
    assert.strictEqual(res.status, 403);

    res = await request(baseUrl, '/api/settings/salary-settings', {
      method: 'PUT',
      headers: { Cookie: cookieFor(users.viewer), 'Content-Type': 'application/json' },
      body: JSON.stringify({ engineeringRate: 700 })
    });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
})().then(() => console.log('settingsApiAccess.contract.test.js passed')).catch((error) => {
  console.error(error);
  process.exit(1);
});
