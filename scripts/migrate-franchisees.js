// Idempotent migration. Default is a read-only preview; pass --apply to write.
require('../services/env');
const fs = require('fs');
const path = require('path');
const { getPool } = require('../services/db');
const { resolveFranchiseeId } = require('../services/franchiseDirectory');
const LEGACY = ['Москва', 'Санкт-Петербург', 'Сочи'];
const TABLES = ['nrp_records', 'report_form_submissions', 'polygon_stats_snapshots', 'polygon_stats_monthly_averages', 'schedule_zones', 'street_worker_machines', 'compensations', 'red_list_performers', 'daily_check_machines'];
function migrateJson(value, field = '') {
  if (Array.isArray(value)) return value.map((entry) => migrateJson(entry, field));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
      LEGACY.includes(key) && ['fioOptionsByCity', 'fio_options_by_city_json'].includes(field) ? resolveFranchiseeId(key) : key,
      migrateJson(entry, key)
    ]));
  }
  return ['city', 'cityScope', 'cityOptions', 'city_scope_json'].includes(field) && LEGACY.includes(value) ? resolveFranchiseeId(value) : value;
}
async function migrate({ apply = false, dataDir = path.join(process.cwd(), 'data') } = {}) {
  const report = { apply, files: [], database: [] };
  // Only application-owned JSON; preserve originals before an explicit apply.
  for (const name of ['nrp.json', 'nrp_base.json', 'report_form_config.json']) {
    const file = path.join(dataDir, name);
    if (!fs.existsSync(file)) continue;
    const original = fs.readFileSync(file, 'utf8');
    const next = JSON.stringify(migrateJson(JSON.parse(original)), null, 2) + '\n';
    if (JSON.stringify(JSON.parse(original)) === JSON.stringify(JSON.parse(next))) continue;
    report.files.push(name);
    if (apply) {
      if (!fs.existsSync(file + '.pre-franchisees.bak')) fs.copyFileSync(file, file + '.pre-franchisees.bak');
      fs.writeFileSync(file, next);
    }
  }
  const pool = await getPool();
  if (!pool) return { ...report, databaseAvailable: false };
  const connection = await pool.getConnection();
  try {
    if (apply) await connection.beginTransaction();
    const [columns] = await connection.query('SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
    const has = (table, column) => columns.some((row) => row.TABLE_NAME === table && row.COLUMN_NAME === column);
    for (const table of TABLES.filter((name) => has(name, 'city'))) {
      for (const city of LEGACY) {
        const [rows] = await connection.query('SELECT COUNT(*) AS count FROM ' + table + ' WHERE city = ?', [city]);
        if (!Number(rows[0].count)) continue;
        report.database.push({ table, from: city, to: resolveFranchiseeId(city), rows: Number(rows[0].count) });
        if (apply) await connection.query('UPDATE ' + table + ' SET city = ? WHERE city = ?', [resolveFranchiseeId(city), city]);
      }
    }
    for (const [table, column] of [['app_users', 'city_scope_json'], ['report_form_config', 'fio_options_by_city_json']]) {
      if (!has(table, column)) continue;
      for (const city of LEGACY) {
        const from = JSON.stringify(city), to = JSON.stringify(resolveFranchiseeId(city));
        const [rows] = await connection.query('SELECT COUNT(*) AS count FROM ' + table + ' WHERE LOCATE(?, CAST(' + column + ' AS CHAR)) > 0', [from]);
        if (!Number(rows[0].count)) continue;
        report.database.push({ table, column, from: city, rows: Number(rows[0].count) });
        if (apply) await connection.query('UPDATE ' + table + ' SET ' + column + ' = REPLACE(CAST(' + column + ' AS CHAR), ?, ?)', [from, to]);
      }
    }
    if (apply) await connection.commit();
    return { ...report, databaseAvailable: true };
  } catch (error) {
    if (apply) await connection.rollback();
    throw error;
  } finally { connection.release(); }
}
if (require.main === module) {
  migrate({ apply: process.argv.includes('--apply') }).then((report) => {
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }).catch((error) => { console.error(error.message); process.exit(1); });
}
module.exports = { migrateJson, migrate };
