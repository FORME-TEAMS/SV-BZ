const { observeMetric } = require('./observability');
function unavailable(message) { return Object.assign(new Error(message || 'База данных перегружена. Повторите запрос позже.'), { status: 503, code: 'DB_BUSY' }); }
function boundPool(pool) {
  const acquire = pool.getConnection.bind(pool);
  pool.getConnection = () => new Promise((resolve, reject) => {
    const start = Date.now(); let expired = false;
    const timer = setTimeout(() => { expired = true; reject(unavailable()); }, Math.max(100, Number(process.env.MYSQL_ACQUIRE_TIMEOUT_MS) || 5000));
    acquire().then(connection => {
      clearTimeout(timer); observeMetric('sql.acquire_ms', Date.now() - start);
      if (expired) { connection.release(); return; }
      if (!connection.__bounded) {
        connection.__bounded = true;
        const query = connection.query.bind(connection);
        connection.query = async (sql, params) => {
          const began = Date.now();
          try { return await query(typeof sql === 'string' ? { sql, timeout: Number(process.env.MYSQL_QUERY_TIMEOUT_MS) || 30000 } : sql, params); }
          catch (error) {
            if (['PROTOCOL_SEQUENCE_TIMEOUT', 'ETIMEDOUT'].includes(error.code)) { connection.destroy(); throw unavailable('Превышено время выполнения запроса к БД'); }
            throw error;
          } finally { observeMetric('sql.query_ms', Date.now() - began); }
        };
      }
      resolve(connection);
    }, error => { clearTimeout(timer); reject(error.message?.includes('Queue limit') ? unavailable() : error); });
  });
  pool.query = async (sql, params) => {
    const connection = await pool.getConnection();
    try { return await connection.query(sql, params); } finally { connection.release(); }
  };
  return pool;
}
module.exports = { boundPool, unavailable };
