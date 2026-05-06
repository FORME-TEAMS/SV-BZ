const crypto = require('crypto');
const { getPool } = require('./db');
const CONFIG_AUTH_USERS = require('../config/authUsers');

const PBKDF2_ITERATIONS = 120000;
const KEY_LENGTH = 64;
const DIGEST = 'sha512';

let authTablePromise = null;
let authUsersSeedPromise = null;

function normalizeLogin(login) {
  return String(login || '').trim();
}

function normalizePassword(password) {
  return String(password || '');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(normalizePassword(password), salt, PBKDF2_ITERATIONS, KEY_LENGTH, DIGEST).toString('hex');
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
      password: normalizePassword(user.password)
    }))
    .filter((user) => user.login && user.password);
}

async function ensureAuthTable() {
  const pool = await getPool();
  if (!pool) throw new Error('DB not connected');

  if (!authTablePromise) {
    authTablePromise = pool.query(`CREATE TABLE IF NOT EXISTS app_users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      login VARCHAR(128) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      password_salt VARCHAR(64) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_app_users_login_active (login, is_active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`).catch((error) => {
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
      for (const user of getSeedUsers()) {
        const { salt, hash } = hashPassword(user.password);
        await pool.query(
          `INSERT INTO app_users (login, password_hash, password_salt, is_active)
           VALUES (?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE login = login`,
          [user.login, hash, salt]
        );
      }
    })().catch((error) => {
      authUsersSeedPromise = null;
      throw error;
    });
  }

  await authUsersSeedPromise;
}

async function findActiveUser(login) {
  const normalizedLogin = normalizeLogin(login);
  if (!normalizedLogin) return null;

  const pool = await ensureAuthTable();
  const [rows] = await pool.query(
    'SELECT id, login FROM app_users WHERE login = ? AND is_active = 1 LIMIT 1',
    [normalizedLogin]
  );

  if (!rows.length) return null;
  return { id: rows[0].id, login: rows[0].login };
}

async function verifyCredentials(login, password) {
  const normalizedLogin = normalizeLogin(login);
  const normalizedPassword = normalizePassword(password);
  if (!normalizedLogin || !normalizedPassword) return null;

  const pool = await ensureAuthTable();
  const [rows] = await pool.query(
    'SELECT id, login, password_hash, password_salt FROM app_users WHERE login = ? AND is_active = 1 LIMIT 1',
    [normalizedLogin]
  );

  if (!rows.length) return null;

  const row = rows[0];
  const { hash } = hashPassword(normalizedPassword, row.password_salt);
  if (!safeEqualHex(hash, row.password_hash)) return null;

  return { id: row.id, login: row.login };
}

module.exports = {
  ensureAuthTable,
  seedAuthUsersFromConfig,
  findActiveUser,
  verifyCredentials,
  hashPassword
};
