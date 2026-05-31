const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-password-e2e-secret';
process.env.BASIC_AUTH_ENABLED = 'false';
process.env.PORT = '0';

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');

const users = {
  manager: { id: 9, login: 'manager', role: 'manager', isActive: true, sessionVersion: 2, permissions: { slots: true } },
};

let lastPasswordChange = null;

require.cache[authServicePath] = {
  id: authServicePath,
  filename: authServicePath,
  loaded: true,
  exports: {
    findActiveUser: async (login) => users[login] || null,
    verifyCredentials: async () => users.manager,
    seedAuthUsersFromConfig: async () => {},
    changeOwnPassword: async (id, currentPassword, newPassword) => {
      if (!currentPassword || !newPassword || String(newPassword).length < 4) throw new Error('Новый пароль слишком короткий');
      lastPasswordChange = { id, currentPassword, newPassword };
      return true;
    },
    canManageUsers: () => false,
    canMutateData: () => true,
    canAccessModule: () => true,
    canExportCsv: () => false,
    canDeleteRecords: () => false,
  }
};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async () => true } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };

const { app, signAuth } = require('../server');

function listen(target) {
  return new Promise((resolve) => {
    const server = target.listen(0, '127.0.0.1', () => resolve(server));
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
  return { status: response.status, data, headers: response.headers };
}

(async () => {
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await request(baseUrl, '/api/me/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: '1', newPassword: '2222' })
    });
    assert.strictEqual(res.status, 401);

    res = await request(baseUrl, '/api/me/password', {
      method: 'PUT',
      headers: { Cookie: cookieFor(users.manager), 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'old-pass', newPassword: 'new-pass-123' })
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.success, true);
    assert.strictEqual(res.data.requireLogin, true);
    assert.ok(lastPasswordChange);
    assert.strictEqual(lastPasswordChange.id, users.manager.id);
    assert.ok((res.headers.get('set-cookie') || '').includes('Max-Age=0'));

    res = await request(baseUrl, '/api/me/password', {
      method: 'PUT',
      headers: { Cookie: cookieFor(users.manager), 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'x', newPassword: '1' })
    });
    assert.strictEqual(res.status, 400);
    assert.match(res.data.error, /короткий/i);
  } finally {
    server.close();
  }
})().then(() => console.log('settingsPasswordE2E.contract.test.js passed')).catch((error) => {
  console.error(error);
  process.exit(1);
});
