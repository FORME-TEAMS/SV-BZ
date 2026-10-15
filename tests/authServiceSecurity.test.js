const assert = require('assert');
const path = require('path');

const dbPath = path.resolve(__dirname, '../services/db.js');
const authServicePath = path.resolve(__dirname, '../services/authService.js');
delete require.cache[dbPath];
delete require.cache[authServicePath];

function makeUser(overrides) {
  return {
    id: 1,
    login: 'admin',
    role: 'admin',
    permissions_json: JSON.stringify({}),
    city_scope_json: JSON.stringify(['Москва']),
    is_active: 1,
    session_version: 1,
    ...overrides,
  };
}

const users = [
  makeUser({ id: 1, login: 'admin-one' }),
  makeUser({ id: 2, login: 'admin-two' }),
  makeUser({ id: 3, login: 'manager', role: 'manager' }),
];

function findUser(id) {
  return users.find((user) => Number(user.id) === Number(id));
}

const pool = {
  async query(sql, params = []) {
    const normalized = String(sql).replace(/\s+/g, ' ').trim();
    if (/^CREATE TABLE IF NOT EXISTS app_users/i.test(normalized)) return [[], []];
    if (/^SHOW COLUMNS FROM app_users LIKE/i.test(normalized)) return [[{ Field: 'existing' }], []];
    if (/SELECT id, login, role, permissions_json, city_scope_json, is_active, session_version FROM app_users WHERE id = \? LIMIT 1/i.test(normalized)) {
      const user = findUser(params[0]);
      return [[user].filter(Boolean), []];
    }
    if (/SELECT COUNT\(\*\) AS count FROM app_users WHERE role = 'admin' AND is_active = 1 AND id <> \?/i.test(normalized)) {
      const count = users.filter((user) => user.role === 'admin' && Number(user.is_active) === 1 && Number(user.id) !== Number(params[0])).length;
      return [[{ count }], []];
    }
    if (/^UPDATE app_users SET/i.test(normalized)) {
      const userId = params[params.length - 1];
      const user = findUser(userId);
      assert.ok(user, `expected user ${userId} to exist`);
      let index = 0;
      if (/role = \?/i.test(normalized)) user.role = params[index++];
      if (/permissions_json = \?/i.test(normalized)) user.permissions_json = params[index++];
      if (/city_scope_json = \?/i.test(normalized)) user.city_scope_json = params[index++];
      if (/is_active = \?/i.test(normalized)) user.is_active = Number(params[index++]);
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`Unexpected query: ${normalized}`);
  },
};

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: { getPool: async () => pool, isDevFallbackEnabled: () => false },
};

const { updateUser } = require('../services/authService');

(async () => {
  await assert.rejects(
    () => updateUser(1, { role: 'manager', isActive: true, permissions: {} }, { id: 1, role: 'admin' }),
    /самого себя/
  );

  users[2].role = 'viewer';
  users[1].is_active = 0;
  await assert.rejects(
    () => updateUser(1, { role: 'manager', isActive: true, permissions: {} }, { id: 2, role: 'admin' }),
    /последнего активного администратора/
  );

  users[1].is_active = 1;
  const updated = await updateUser(1, { role: 'manager', isActive: true, permissions: {} }, { id: 2, role: 'admin' });
  assert.strictEqual(updated.role, 'manager');
  assert.strictEqual(updated.isActive, true);
  assert.deepStrictEqual(updated.cityScope, ['76663cd1-710b-490f-aabc-997660fee3f7']);

  console.log('authServiceSecurity.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
