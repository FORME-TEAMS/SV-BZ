const mysql = require('mysql2/promise');

const DB_ENABLED = String(process.env.MYSQL_ENABLED || 'true').toLowerCase() !== 'false';

let pool;

function hasConfig() {
  return Boolean(process.env.MYSQL_HOST && process.env.MYSQL_USER && process.env.MYSQL_DATABASE);
}

async function getPool() {
  if (!DB_ENABLED || !hasConfig()) return null;
  if (!pool) {
    pool = mysql.createPool({
      host: 'shuloquaticu.beget.app',
      port: 3306,  // убрал Number(process.env...)
      user: 'love-connects',
      password: '0666101600zxC/',
      database: 'bz',
      waitForConnections: true,
      connectionLimit: 10,  // убрал Number(process.env...)
      charset: 'utf8mb4'
    });
  }
  return pool;
}

async function initDb() {
  const p = await getPool();
  if (!p) return false;
  await p.query(`CREATE TABLE IF NOT EXISTS nrp_records (
    display_number VARCHAR(128) PRIMARY KEY,
    place_name TEXT,
    address TEXT,
    vending_type TEXT,
    cells_total VARCHAR(64),
    last_disconnection VARCHAR(128),
    days_offline VARCHAR(64),
    franchisee_name TEXT,
    b2b VARCHAR(255),
    reason TEXT,
    tracker TEXT,
    status VARCHAR(128),
    report_date VARCHAR(128),
    is_new TINYINT(1) NOT NULL DEFAULT 0,
    is_important TINYINT(1) NOT NULL DEFAULT 0,
    is_tracker_task TINYINT(1) NOT NULL DEFAULT 0,
    is_observed TINYINT(1) NOT NULL DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  return true;
}

module.exports = { getPool, initDb, hasConfig };
