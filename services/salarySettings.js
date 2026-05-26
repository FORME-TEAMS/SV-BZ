const fs = require('fs');
const path = require('path');
const { getPool, isDevFallbackEnabled } = require('./db');

const SETTINGS_FILE = path.join(__dirname, '../data/salary_settings.json');

const DEFAULT_SALARY_SETTINGS = {
  engineeringRate: 600,
  iotRate: 1000,
  moverRate: 200,
  courierRate: 85,
  moverFixedPay: 3000,
  moverFixedMin: 11,
  moverFixedMax: 15
};

function normalizeSalarySettings(settings = {}) {
  const next = { ...DEFAULT_SALARY_SETTINGS };
  for (const key of Object.keys(next)) {
    const value = Number(settings[key]);
    if (Number.isFinite(value) && value >= 0) next[key] = value;
  }
  next.moverFixedMin = Math.max(0, Math.floor(next.moverFixedMin));
  next.moverFixedMax = Math.max(next.moverFixedMin, Math.floor(next.moverFixedMax));
  return next;
}

function readSettingsFile() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return DEFAULT_SALARY_SETTINGS;
    return normalizeSalarySettings(JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')));
  } catch (error) {
    console.error('❌ Error reading salary settings fallback:', error.message);
    return DEFAULT_SALARY_SETTINGS;
  }
}

function writeSettingsFile(settings) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(normalizeSalarySettings(settings), null, 2), 'utf8');
}

async function ensureSalarySettingsTable() {
  const pool = await getPool();
  if (!pool) {
    if (!isDevFallbackEnabled()) throw new Error('DB not connected; salary settings JSON fallback disabled outside dev mode');
    return null;
  }
  await pool.query(`CREATE TABLE IF NOT EXISTS salary_settings (
    id TINYINT PRIMARY KEY DEFAULT 1,
    engineering_rate DECIMAL(12,2) NOT NULL DEFAULT 600,
    iot_rate DECIMAL(12,2) NOT NULL DEFAULT 1000,
    mover_rate DECIMAL(12,2) NOT NULL DEFAULT 200,
    courier_rate DECIMAL(12,2) NOT NULL DEFAULT 85,
    mover_fixed_pay DECIMAL(12,2) NOT NULL DEFAULT 3000,
    mover_fixed_min INT NOT NULL DEFAULT 11,
    mover_fixed_max INT NOT NULL DEFAULT 15,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  await pool.query(
    `INSERT INTO salary_settings (id) VALUES (1)
     ON DUPLICATE KEY UPDATE id = id`
  );
  return pool;
}

function rowToSettings(row) {
  return normalizeSalarySettings({
    engineeringRate: row.engineering_rate,
    iotRate: row.iot_rate,
    moverRate: row.mover_rate,
    courierRate: row.courier_rate,
    moverFixedPay: row.mover_fixed_pay,
    moverFixedMin: row.mover_fixed_min,
    moverFixedMax: row.mover_fixed_max
  });
}

async function getSalarySettings() {
  try {
    const pool = await ensureSalarySettingsTable();
    if (!pool) {
      if (!isDevFallbackEnabled()) throw new Error('DB not connected; salary settings JSON fallback disabled outside dev mode');
      return readSettingsFile();
    }
    const [rows] = await pool.query('SELECT * FROM salary_settings WHERE id = 1 LIMIT 1');
    return rows.length ? rowToSettings(rows[0]) : DEFAULT_SALARY_SETTINGS;
  } catch (error) {
    console.error('❌ Error getting salary settings:', error.message);
    if (!isDevFallbackEnabled()) throw error;
    return readSettingsFile();
  }
}

async function updateSalarySettings(settings) {
  const normalized = normalizeSalarySettings(settings);
  try {
    const pool = await ensureSalarySettingsTable();
    if (!pool) {
      if (!isDevFallbackEnabled()) throw new Error('DB not connected; salary settings JSON fallback disabled outside dev mode');
      writeSettingsFile(normalized);
      return normalized;
    }
    await pool.query(
      `UPDATE salary_settings SET
        engineering_rate = ?, iot_rate = ?, mover_rate = ?, courier_rate = ?,
        mover_fixed_pay = ?, mover_fixed_min = ?, mover_fixed_max = ?
       WHERE id = 1`,
      [
        normalized.engineeringRate,
        normalized.iotRate,
        normalized.moverRate,
        normalized.courierRate,
        normalized.moverFixedPay,
        normalized.moverFixedMin,
        normalized.moverFixedMax
      ]
    );
    return normalized;
  } catch (error) {
    console.error('❌ Error updating salary settings:', error.message);
    if (!isDevFallbackEnabled()) throw error;
    writeSettingsFile(normalized);
    return normalized;
  }
}

module.exports = {
  DEFAULT_SALARY_SETTINGS,
  normalizeSalarySettings,
  ensureSalarySettingsTable,
  getSalarySettings,
  updateSalarySettings
};
