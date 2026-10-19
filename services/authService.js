const crypto = require('crypto');
const { getPool, isDevFallbackEnabled } = require('./db');
const CONFIG_AUTH_USERS = require('../config/authUsers');
const { MODULES } = require('../config/modules');
const { normalizeCityScope, cityKey, listCities } = require('./cityDirectory');

const PBKDF2_ITERATIONS = 120000;
const KEY_LENGTH = 64;
const DIGEST = 'sha512';
const ROLES = ['admin', 'manager', 'viewer'];
const PERMISSIONS = MODULES.map((module) => module.key);
const ROLE_PERMISSIONS = {
  admin: Object.fromEntries(PERMISSIONS.map((permission) => [permission, true])),
  manager: { operationStats: true, slots: true, heatmap: true, nrp: true, salary: true, compensations: true, redList: true, csvExport: true, deleteRecords: false },
  viewer: { operationStats: true, slots: true, heatmap: true, nrp: true, salary: true, compensations: true, redList: true, csvExport: false, deleteRecords: false }
};

let authTablePromise = null;
let authUsersSeedPromise = null;

function normalizeLogin(login) {
  return String(login || '').trim();
}

function normalizePassword(password) {
  return String(password || '');
}

function normalizeRole(role) {
  return ROLES.includes(role) ? role : 'viewer';
}

function canAccessCity(user, city) {
  if (!listCities().some((row) => row.isActive !== false && row.id === cityKey(city))) return false;
  const scope = normalizeCityScope(user?.franchiseeScope ?? user?.cityScope, user?.role);
  if (!scope.length) return true;
  return scope.map(cityKey).includes(cityKey(city));
}

function cityScopeForQuery(user) {
  return normalizeCityScope(user?.franchiseeScope ?? user?.cityScope, user?.role);
}

function filterRowsByUserCity(user, rows = [], cityGetter = (row) => row?.city) {
  const scope = cityScopeForQuery(user);
  if (!scope.length) return rows;
  const allowed = new Set(scope.map(cityKey));
  return rows.filter((row) => allowed.has(cityKey(cityGetter(row))));
}

function normalizePermissions(role, permissions = null) {
  const base = { ...(ROLE_PERMISSIONS[normalizeRole(role)] || ROLE_PERMISSIONS.viewer) };
  if (!permissions) return base;
  let parsed = permissions;
  if (typeof permissions === 'string') {
    try { parsed = JSON.parse(permissions); } catch (e) { parsed = {}; }
  }
  for (const permission of PERMISSIONS) {
    if (Object.prototype.hasOwnProperty.call(parsed, permission)) base[permission] = Boolean(parsed[permission]);
  }
  return base;
}


function validatePasswordStrength(password, label = 'Пароль') {
  const normalized = normalizePassword(password);
  if (normalized.length < 8) throw new Error(`${label} должен быть не короче 8 символов`);
  if (!/[A-Za-zА-Яа-я]/.test(normalized) || !/\d/.test(normalized)) {
    throw new Error(`${label} должен содержать буквы и цифры`);
  }
  return normalized;
}

async function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const bytes = await new Promise((resolve, reject) => crypto.pbkdf2(normalizePassword(password), salt, PBKDF2_ITERATIONS, KEY_LENGTH, DIGEST, (error, result) => error ? reject(error) : resolve(result)));
  const hash = bytes.toString('hex');
  return { salt, hash };
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a || ''), 'hex');
  const right = Buffer.from(String(b || ''), 'hex');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function getSeedUsers() {
  return CONFIG_AUTH_USERS
    .map((user) => ({
      login: normalizeLogin(user.login),
      password: normalizePassword(user.password),
      passwordHash: user.passwordHash || user.password_hash || '',
      passwordSalt: user.passwordSalt || user.password_salt || '',
      role: normalizeRole(user.role || 'admin'),
      permissions: user.permissions || null,
      cityScope: normalizeCityScope(user.cityScope || user.city_scope || user.cities, user.role || 'admin')
    }))
    .filter((user) => user.login && (user.password || (user.passwordHash && user.passwordSalt)));
}


function configUserToSafeUser(user, index = 0) {
  const role = normalizeRole(user.role || 'admin');
  return {
    id: `config:${index}`,
    login: normalizeLogin(user.login),
    role,
    permissions: normalizePermissions(role, user.permissions),
    cityScope: normalizeCityScope(user.franchiseeScope ?? user.cityScope, role),
    franchiseeScope: normalizeCityScope(user.franchiseeScope ?? user.cityScope, role),
    isActive: true
  };
}

function findConfigUser(login) {
  const normalizedLogin = normalizeLogin(login);
  if (!isDevFallbackEnabled() || !normalizedLogin) return null;
  const users = getSeedUsers();
  const index = users.findIndex((user) => normalizeLogin(user.login) === normalizedLogin);
  if (index === -1) return null;
  return { user: users[index], index };
}

async function verifyConfigCredentials(login, password) {
  const match = findConfigUser(login);
  if (!match) return null;
  const normalizedPassword = normalizePassword(password);
  const { user, index } = match;
  if (user.passwordHash && user.passwordSalt) {
    const { hash } = await hashPassword(normalizedPassword, user.passwordSalt);
    if (!safeEqualHex(hash, user.passwordHash)) return null;
  } else if (normalizePassword(user.password) !== normalizedPassword) {
    return null;
  }
  return configUserToSafeUser(user, index);
}

async function ensureAuthTable() {
  const pool = await getPool();
  if (!pool) throw new Error('DB not connected');

  if (!authTablePromise) {
    authTablePromise = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS app_users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        login VARCHAR(128) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        password_salt VARCHAR(64) NOT NULL,
        role VARCHAR(32) NOT NULL DEFAULT 'viewer',
        permissions_json JSON NULL,
        city_scope_json JSON NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        session_version INT NOT NULL DEFAULT 1,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_app_users_login_active (login, is_active),
        INDEX idx_app_users_role (role)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

      const [roleColumns] = await pool.query("SHOW COLUMNS FROM app_users LIKE 'role'");
      if (!roleColumns.length) {
        await pool.query("ALTER TABLE app_users ADD COLUMN role VARCHAR(32) NOT NULL DEFAULT 'viewer' AFTER password_salt");
      }
      const [permissionColumns] = await pool.query("SHOW COLUMNS FROM app_users LIKE 'permissions_json'");
      if (!permissionColumns.length) {
        await pool.query("ALTER TABLE app_users ADD COLUMN permissions_json JSON NULL AFTER role");
      }
      const [cityScopeColumns] = await pool.query("SHOW COLUMNS FROM app_users LIKE 'city_scope_json'");
      if (!cityScopeColumns.length) {
        await pool.query("ALTER TABLE app_users ADD COLUMN city_scope_json JSON NULL AFTER permissions_json");
      }
      const [sessionVersionColumns] = await pool.query("SHOW COLUMNS FROM app_users LIKE 'session_version'");
      if (!sessionVersionColumns.length) {
        await pool.query("ALTER TABLE app_users ADD COLUMN session_version INT NOT NULL DEFAULT 1 AFTER is_active");
      }
    })().catch((error) => {
      authTablePromise = null;
      throw error;
    });
  }

  await authTablePromise;
  return pool;
}

async function seedAuthUsersFromConfig() {
  const pool = await ensureAuthTable();

  if (!authUsersSeedPromise) {
    authUsersSeedPromise = (async () => {
      const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM app_users');
      if (Number(count) > 0) return;

      for (const user of getSeedUsers()) {
        const { salt, hash } = await hashPassword(user.password);
        await pool.query(
          `INSERT INTO app_users (login, password_hash, password_salt, role, permissions_json, city_scope_json, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [user.login, hash, salt, user.role, JSON.stringify(normalizePermissions(user.role)), JSON.stringify(normalizeCityScope(user.cityScope, user.role))]
        );
      }
    })().catch((error) => {
      authUsersSeedPromise = null;
      throw error;
    });
  }

  await authUsersSeedPromise;
}

function rowToSafeUser(row) {
  return {
    id: row.id,
    login: row.login,
    role: normalizeRole(row.role),
    permissions: normalizePermissions(row.role, row.permissions_json),
    cityScope: normalizeCityScope(row.city_scope_json, row.role),
    franchiseeScope: normalizeCityScope(row.city_scope_json, row.role),
    isActive: Boolean(row.is_active),
    sessionVersion: Number(row.session_version || 1)
  };
}

async function findActiveUser(login) {
  const normalizedLogin = normalizeLogin(login);
  if (!normalizedLogin) return null;

  try {
    const pool = await ensureAuthTable();
    const [rows] = await pool.query(
      'SELECT id, login, role, permissions_json, city_scope_json, is_active, session_version FROM app_users WHERE login = ? AND is_active = 1 LIMIT 1',
      [normalizedLogin]
    );

    if (rows.length) return rowToSafeUser(rows[0]);
  } catch (error) {
    if (!isDevFallbackEnabled()) throw error;
    console.warn('⚠️ Auth DB unavailable, using dev config auth fallback:', error.message);
  }

  const match = findConfigUser(normalizedLogin);
  return match ? configUserToSafeUser(match.user, match.index) : null;
}

async function verifyCredentials(login, password) {
  const normalizedLogin = normalizeLogin(login);
  const normalizedPassword = normalizePassword(password);
  if (!normalizedLogin || !normalizedPassword) return null;

  try {
    const pool = await ensureAuthTable();
    const [rows] = await pool.query(
      'SELECT id, login, role, permissions_json, city_scope_json, is_active, session_version, password_hash, password_salt FROM app_users WHERE login = ? AND is_active = 1 LIMIT 1',
      [normalizedLogin]
    );

    if (rows.length) {
      const row = rows[0];
      const { hash } = await hashPassword(normalizedPassword, row.password_salt);
      return safeEqualHex(hash, row.password_hash) ? rowToSafeUser(row) : null;
    }
  } catch (error) {
    if (!isDevFallbackEnabled()) throw error;
    console.warn('⚠️ Auth DB unavailable, using dev config credential fallback:', error.message);
  }

  return verifyConfigCredentials(normalizedLogin, normalizedPassword);
}

async function listUsers() {
  const pool = await ensureAuthTable();
  const [rows] = await pool.query('SELECT id, login, role, permissions_json, city_scope_json, is_active, session_version FROM app_users ORDER BY login ASC');
  return rows.map(rowToSafeUser);
}

async function createUser({ login, password, role, permissions, cityScope }) {
  const normalizedLogin = normalizeLogin(login);
  const normalizedPassword = normalizePassword(password);
  const normalizedRole = normalizeRole(role);
  if (!normalizedLogin) throw new Error('Логин обязателен');
  validatePasswordStrength(normalizedPassword);

  const normalizedCityScope = normalizeCityScope(cityScope, normalizedRole);

  const pool = await ensureAuthTable();
  const { salt, hash } = await hashPassword(normalizedPassword);
  await pool.query(
    `INSERT INTO app_users (login, password_hash, password_salt, role, permissions_json, city_scope_json, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [normalizedLogin, hash, salt, normalizedRole, JSON.stringify(normalizePermissions(normalizedRole, permissions)), JSON.stringify(normalizedCityScope)]
  );
  return findActiveUser(normalizedLogin);
}

async function updateUser(id, { password, role, isActive, permissions, cityScope }, actorUser = null) {
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) throw new Error('Некорректный пользователь');

  const pool = await ensureAuthTable();
  const [currentRows] = await pool.query('SELECT id, login, role, permissions_json, city_scope_json, is_active, session_version FROM app_users WHERE id = ? LIMIT 1', [userId]);
  if (!currentRows.length) throw new Error('Пользователь не найден');
  const currentUser = rowToSafeUser(currentRows[0]);

  const nextRole = role ? normalizeRole(role) : currentUser.role;
  const nextIsActive = typeof isActive === 'boolean' ? isActive : currentUser.isActive;
  const nextPermissions = normalizePermissions(nextRole, permissions || currentUser.permissions);
  const nextCityScope = normalizeCityScope(cityScope !== undefined ? cityScope : currentUser.cityScope, nextRole);
  if (actorUser?.id === userId && (!nextIsActive || nextRole !== 'admin')) {
    throw new Error('Нельзя снять права администратора или отключить самого себя');
  }
  if (currentUser.role === 'admin' && currentUser.isActive && (nextRole !== 'admin' || !nextIsActive)) {
    const [[{ count }]] = await pool.query("SELECT COUNT(*) AS count FROM app_users WHERE role = 'admin' AND is_active = 1 AND id <> ?", [userId]);
    if (Number(count) === 0) throw new Error('Нельзя убрать последнего активного администратора');
  }

  const updates = [];
  const values = [];
  if (role) {
    updates.push('role = ?');
    values.push(nextRole);
  }
  updates.push('permissions_json = ?', 'city_scope_json = ?');
  values.push(JSON.stringify(nextPermissions), JSON.stringify(nextCityScope));
  if (typeof isActive === 'boolean') {
    updates.push('is_active = ?');
    values.push(Number(nextIsActive));
  }
  if (password) {
    const normalizedPassword = normalizePassword(password);
    validatePasswordStrength(normalizedPassword);
    const { salt, hash } = await hashPassword(normalizedPassword);
    updates.push('password_hash = ?', 'password_salt = ?');
    values.push(hash, salt);
  }
  if (!updates.length) throw new Error('Нет изменений');

  values.push(userId);
  await pool.query(`UPDATE app_users SET ${updates.join(', ')} WHERE id = ?`, values);

  const [rows] = await pool.query('SELECT id, login, role, permissions_json, city_scope_json, is_active, session_version FROM app_users WHERE id = ? LIMIT 1', [userId]);
  if (!rows.length) throw new Error('Пользователь не найден');
  return rowToSafeUser(rows[0]);
}


async function changeOwnPassword(userId, currentPassword, newPassword) {
  const normalizedNewPassword = normalizePassword(newPassword);
  validatePasswordStrength(normalizedNewPassword, 'Новый пароль');
  const pool = await ensureAuthTable();
  const [rows] = await pool.query('SELECT id, login, password_hash, password_salt FROM app_users WHERE id = ? AND is_active = 1 LIMIT 1', [userId]);
  if (!rows.length) throw new Error('Пользователь не найден');
  const row = rows[0];
  const { hash: currentHash } = await hashPassword(normalizePassword(currentPassword), row.password_salt);
  if (!safeEqualHex(currentHash, row.password_hash)) throw new Error('Текущий пароль неверный');
  const { salt, hash } = await hashPassword(normalizedNewPassword);
  await pool.query('UPDATE app_users SET password_hash = ?, password_salt = ?, session_version = session_version + 1 WHERE id = ?', [hash, salt, userId]);
  return true;
}

function canManageUsers(user) {
  return user?.role === 'admin';
}

function hasPermission(user, permission) {
  if (!user) return false;
  return Boolean(normalizePermissions(user.role, user.permissions)[permission]);
}

function canAccessModule(user, moduleName) {
  return hasPermission(user, moduleName);
}

function canExportCsv(user) {
  return hasPermission(user, 'csvExport');
}

function canDeleteRecords(user) {
  return hasPermission(user, 'deleteRecords');
}

function canMutateData(user) {
  return user?.role === 'admin' || user?.role === 'manager';
}

module.exports = {
  ensureAuthTable,
  seedAuthUsersFromConfig,
  findActiveUser,
  verifyCredentials,
  hashPassword,
  listUsers,
  createUser,
  updateUser,
  changeOwnPassword,
  canManageUsers,
  canMutateData,
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  normalizePermissions,
  validatePasswordStrength,
  verifyConfigCredentials,
  canAccessModule,
  canExportCsv,
  canDeleteRecords,
  normalizeCityScope,
  canAccessCity,
  cityScopeForQuery,
  filterRowsByUserCity
};

