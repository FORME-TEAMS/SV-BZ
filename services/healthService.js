const fs = require('fs');
const path = require('path');
const { getPool, hasConfig } = require('./db');
const { getEnvLoadStatus } = require('./env');
const { getObservabilitySnapshot } = require('./observability');

function checkPath(targetPath, mode = fs.constants.R_OK) {
  const resolved = path.resolve(targetPath);
  const label = path.basename(resolved) || resolved;
  if (!fs.existsSync(resolved)) {
    return { ok: false, name: label, exists: false, error: 'Path does not exist' };
  }
  try {
    fs.accessSync(resolved, mode);
    return { ok: true, name: label, exists: true };
  } catch (error) {
    return { ok: false, name: label, exists: true, error: error.message };
  }
}

function listMigrationFiles() {
  const migrationsDir = path.join(__dirname, '../migrations');
  if (!fs.existsSync(migrationsDir)) return [];
  return fs.readdirSync(migrationsDir).filter((file) => /^\d+_.*\.sql$/.test(file)).sort();
}

async function readinessCheck(task) {
  let timer;
  try {
    return await Promise.race([task(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Readiness dependency timed out')), 2000); })]);
  } finally { clearTimeout(timer); }
}

async function checkDatabase() {
  if (!hasConfig()) {
    return { ok: true, configured: false, message: 'MySQL env is not configured; DB checks skipped' };
  }
  const pool = await getPool();
  if (!pool) return { ok: false, configured: true, error: 'DB pool unavailable' };
  await pool.query({ sql: 'SELECT 1', timeout: 1500 });
  return { ok: true, configured: true };
}

async function checkMigrations() {
  const files = listMigrationFiles();
  if (!hasConfig()) return { ok: true, configured: false, files: files.length, applied: null };
  const pool = await getPool();
  if (!pool) return { ok: false, configured: true, files: files.length, applied: null, error: 'DB pool unavailable' };
  try {
    const [rows] = await pool.query({ sql: 'SELECT name FROM schema_migrations', timeout: 1500 });
    const appliedNames = new Set(rows.map((row) => row.name));
    const pending = files.filter((file) => !appliedNames.has(file));
    return { ok: pending.length === 0, configured: true, files: files.length, applied: rows.length, pending };
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') {
      return { ok: false, configured: true, files: files.length, applied: 0, pending: files, error: 'schema_migrations table is missing' };
    }
    throw error;
  }
}

async function buildHealthReport() {
  const envStatus = getEnvLoadStatus();
  const checks = {
    app: { ok: true, uptimeSec: Math.round(process.uptime()), node: process.version, env: process.env.NODE_ENV || 'development' },
    filesystem: {
      data: checkPath(path.join(process.cwd(), 'data'), fs.constants.R_OK | fs.constants.W_OK),
      uploads: checkPath(path.join(process.cwd(), 'uploads'), fs.constants.R_OK | fs.constants.W_OK),
    },
    db: null,
    migrations: null,
    observability: { ok: true, counters: getObservabilitySnapshot(), browserAlerts: require('./clientTelemetry').alerts() },
    env: {
      ok: true,
      loaded: envStatus.loaded,
      loadedFile: envStatus.loadedPath ? path.basename(envStatus.loadedPath) : null,
    },
  };

  try {
    checks.db = await readinessCheck(checkDatabase);
  } catch (error) {
    checks.db = { ok: false, configured: hasConfig(), error: error.message };
  }

  try {
    checks.migrations = await readinessCheck(checkMigrations);
  } catch (error) {
    checks.migrations = { ok: false, configured: hasConfig(), files: listMigrationFiles().length, error: error.message };
  }

  const ok = Object.values(checks).every((check) => {
    if (!check) return false;
    if (check.ok === false) return false;
    if (check.data && check.data.ok === false) return false;
    if (check.uploads && check.uploads.ok === false) return false;
    return true;
  });

  return { status: ok ? 'ok' : 'degraded', checkedAt: new Date().toISOString(), checks };
}

async function sendHealth(req, res) {
  return res.status(200).json({ status: 'ok', uptimeSec: Math.round(process.uptime()) });
}
let readyFlight = null, readyCache = null;
async function sendReady(req, res) {
  if (!readyCache || Date.now() - readyCache.at > 3000) {
    if (!readyFlight) readyFlight = buildHealthReport().then(report => { readyCache = { at: Date.now(), report }; }).finally(() => { readyFlight = null; });
    await readyFlight;
  }
  const report = readyCache.report, ready = report.status === 'ok';
  res.set('Cache-Control', 'no-store');
  return res.status(ready ? 200 : 503).json({ ...report, ready });
}

module.exports = { buildHealthReport, sendHealth, sendReady, listMigrationFiles, checkPath };
