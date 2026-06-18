const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-settings-cities-secret';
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

require.cache[authServicePath] = { id: authServicePath, filename: authServicePath, loaded: true, exports: {
  findActiveUser: async (login) => users[login] || null,
  verifyCredentials: async () => users.admin,
  seedAuthUsersFromConfig: async () => {}, changeOwnPassword: async () => true,
  listUsers: async () => [users.admin, users.viewer], createUser: async () => ({}), updateUser: async () => ({}),
  canManageUsers: (u) => u?.role === 'admin', canMutateData: () => true, canAccessModule: () => true, canExportCsv: () => false, canDeleteRecords: () => false,
  ROLES: ['admin', 'manager', 'viewer'], PERMISSIONS: ['slots'], ROLE_PERMISSIONS: { admin: { slots: true }, viewer: { slots: true } },
}};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async () => true, listAuditLogs: async () => [] } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };
require.cache[salarySettingsPath] = { id: salarySettingsPath, filename: salarySettingsPath, loaded: true, exports: { getSalarySettings: async () => ({}), updateSalarySettings: async () => ({}) , DEFAULT_SALARY_SETTINGS: { engineeringRate: 600, iotRate: 1000, moverRate: 200, courierRate: 85, moverFixedPay: 3000, moverFixedMin: 11, moverFixedMax: 15}} };
require.cache[cityDirectoryPath] = { id: cityDirectoryPath, filename: cityDirectoryPath, loaded: true, exports: { listCities: () => [{ name: 'Москва', isActive: true, folderCode: 'msk' }], cityFolderCode: () => 'msk', resolveCity: (city) => city || 'Москва' } };

const { app, signAuth } = require('../server');
const listen = (a) => new Promise((r)=>{const s=a.listen(0,'127.0.0.1',()=>r(s));});
const cookieFor=(u)=>`app_auth=${encodeURIComponent(signAuth(u))}`;

(async()=>{
  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await fetch(`${base}/api/settings/cities`, { headers: { Cookie: cookieFor(users.viewer) } });
    assert.strictEqual(res.status, 403);

    res = await fetch(`${base}/api/settings/cities`, { headers: { Cookie: cookieFor(users.admin) } });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data.cities));
    assert.strictEqual(data.cities[0].folderCode, 'msk');
    assert.ok(String(data.cities[0].polygonsDir || '').includes('polygons'));
  } finally { server.close(); }
})().then(()=>console.log('settingsCitiesAccess.contract.test.js passed')).catch((e)=>{console.error(e);process.exit(1);});
