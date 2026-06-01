const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-password-csrf-secret';
process.env.BASIC_AUTH_ENABLED = 'false';
process.env.PORT = '0';

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');
const logs = [];
const user = { id: 5, login: 'manager', role: 'manager', isActive: true, sessionVersion: 1, permissions: { slots: true } };

require.cache[authServicePath] = { id: authServicePath, filename: authServicePath, loaded: true, exports: {
  findActiveUser: async (login) => (login === user.login ? user : null),
  verifyCredentials: async () => user,
  seedAuthUsersFromConfig: async () => {},
  changeOwnPassword: async () => true,
  canManageUsers: () => false, canMutateData: () => true, canAccessModule: () => true, canExportCsv: () => false, canDeleteRecords: () => false,
}};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async (r) => { logs.push(r); return true; } } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };

const { app, signAuth } = require('../server');
const listen = (a) => new Promise((r)=>{const s=a.listen(0,'127.0.0.1',()=>r(s));});

(async()=>{
  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/me/password`, {
      method: 'PUT',
      headers: {
        Cookie: `app_auth=${encodeURIComponent(signAuth(user))}`,
        Origin: 'https://evil.example',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ currentPassword: 'a', newPassword: 'bcd4' })
    });
    assert.strictEqual(res.status, 403);
    const data = await res.json();
    assert.match(data.error, /CSRF/);
    assert.ok(logs.some((l) => l.action === 'csrf_origin_blocked'));
  } finally { server.close(); }
})().then(()=>console.log('settingsPasswordCsrf.contract.test.js passed')).catch((e)=>{console.error(e);process.exit(1);});
