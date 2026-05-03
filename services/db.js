const mysql = require('mysql2/promise');

// Временно отключаем проверки для теста
const DB_ENABLED = true; // Принудительно включаем

let pool = null;

function hasConfig() {
  // Временно всегда возвращаем true для теста
  return true;
}

async function getPool() {
  if (!DB_ENABLED) {
    console.log('❌ DB_ENABLED = false');
    return null;
  }
  
  if (!hasConfig()) {
    console.log('❌ hasConfig() = false');
    console.log('Check env:', {
      host: process.env.MYSQL_HOST,
      user: process.env.MYSQL_USER,
      database: process.env.MYSQL_DATABASE
    });
    return null;
  }
  
  if (!pool) {
    try {
      console.log('🔌 Creating MySQL pool...');
      pool = mysql.createPool({
        host: process.env.MYSQL_HOST || 'shuloquaticu.beget.app',
        port: Number(process.env.MYSQL_PORT || 3306),
        user: process.env.MYSQL_USER || 'bz',
        password: process.env.MYSQL_PASSWORD || '0666101600zxC/',
        database: process.env.MYSQL_DATABASE || 'bz',
        waitForConnections: true,
        connectionLimit: Number(process.env.MYSQL_CONNECTION_LIMIT || 10),
        charset: 'utf8mb4'
      });
      
      // Тестируем подключение
      const testConn = await pool.getConnection();
      await testConn.ping();
      testConn.release();
      console.log('✅ MySQL pool created and tested successfully');
    } catch (error) {
      console.error('❌ Failed to create MySQL pool:', error.message);
      console.error('Error details:', error);
      return null;
    }
  }
  return pool;
}

async function initDb() {
  try {
    const pool = await getPool();
    if (!pool) {
      console.log('⚠️ Cannot initialize DB: pool not available');
      return false;
    }
    
    console.log('📋 Creating table if not exists...');
    await pool.query(`CREATE TABLE IF NOT EXISTS nrp_records (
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
    
    console.log('✅ Database initialized successfully');
    return true;
  } catch (error) {
    console.error('❌ Error initializing database:', error.message);
    return false;
  }
}

module.exports = { getPool, initDb, hasConfig };