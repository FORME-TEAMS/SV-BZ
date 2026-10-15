const fs = require('fs');
const path = require('path');
const { getPool, isDevFallbackEnabled } = require('./db');
const { recordAuditWriteFailure } = require('./observability');

const AUDIT_FILE = path.join(__dirname, '../data/audit_logs.json');
const auditSchemaPromises = new WeakMap();

function readAuditFile() {
  try {
    if (!fs.existsSync(AUDIT_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('❌ Error reading audit fallback:', error.message);
    return [];
  }
}

function writeAuditFile(records) {
  fs.mkdirSync(path.dirname(AUDIT_FILE), { recursive: true });
  fs.writeFileSync(AUDIT_FILE, JSON.stringify(records, null, 2), 'utf8');
}

async function ensureAuditTable() {
  const pool = await getPool();
  if (!pool) {
    if (!isDevFallbackEnabled()) throw new Error('DB not connected; audit JSON fallback disabled outside dev mode');
    return null;
  }
  let initialized = auditSchemaPromises.get(pool);
  if (!initialized) {
    initialized = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS audit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(128),
    action VARCHAR(64) NOT NULL,
    created_by VARCHAR(128),
    before_json JSON NULL,
    after_json JSON NULL,
    changes_json JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_entity (entity_type, entity_id),
    INDEX idx_audit_created_at (created_at),
    INDEX idx_audit_created_by (created_by)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
      const [changesColumns] = await pool.query("SHOW COLUMNS FROM audit_logs LIKE 'changes_json'");
      if (!changesColumns.length) {
        await pool.query("ALTER TABLE audit_logs ADD COLUMN changes_json JSON NULL AFTER after_json");
      }
    })().catch(error => { auditSchemaPromises.delete(pool); throw error; });
    auditSchemaPromises.set(pool, initialized);
  }
  await initialized;
  return pool;
}

function safeJson(value) {
  if (value === undefined) return null;
  return JSON.stringify(value ?? null);
}

function normalizeComparable(value) {
  if (value === undefined) return null;
  return value;
}

function buildChanges(before, after) {
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].reduce((changes, key) => {
    const from = normalizeComparable(before[key]);
    const to = normalizeComparable(after[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) changes.push({ field: key, from, to });
    return changes;
  }, []);
}

async function logAudit({ entityType, entityId = '', action, createdBy = '', before = null, after = null, changes = null }) {
  if (!entityType || !action) return false;
  const record = {
    id: Date.now(),
    entityType,
    entityId: String(entityId || ''),
    action,
    createdBy: String(createdBy || ''),
    before,
    after,
    changes: changes || buildChanges(before, after),
    createdAt: new Date().toISOString()
  };

  try {
    const pool = await ensureAuditTable();
    if (!pool) {
      if (!isDevFallbackEnabled()) return false;
      const records = readAuditFile();
      records.unshift(record);
      writeAuditFile(records.slice(0, 1000));
      return true;
    }
    await pool.query(
      `INSERT INTO audit_logs (entity_type, entity_id, action, created_by, before_json, after_json, changes_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [record.entityType, record.entityId, record.action, record.createdBy, safeJson(before), safeJson(after), safeJson(record.changes)]
    );
    return true;
  } catch (error) {
    recordAuditWriteFailure();
    console.error('❌ Error writing audit log:', error.message);
    if (!isDevFallbackEnabled()) return false;
    const records = readAuditFile();
    records.unshift(record);
    writeAuditFile(records.slice(0, 1000));
    return false;
  }
}

async function listAuditLogs(limit = 100) {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  try {
    const pool = await ensureAuditTable();
    if (!pool) return isDevFallbackEnabled() ? readAuditFile().slice(0, safeLimit) : [];
    const [rows] = await pool.query(
      `SELECT id, entity_type, entity_id, action, created_by, before_json, after_json, changes_json, created_at
       FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT ?`,
      [safeLimit]
    );
    return rows.map((row) => ({
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      createdBy: row.created_by,
      before: row.before_json,
      after: row.after_json,
      changes: row.changes_json,
      createdAt: row.created_at
    }));
  } catch (error) {
    console.error('❌ Error listing audit logs:', error.message);
    return isDevFallbackEnabled() ? readAuditFile().slice(0, safeLimit) : [];
  }
}

async function listAuditLogsForEntity(entityType, entityId, limit = 100) {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const normalizedType = String(entityType || '');
  const normalizedId = String(entityId || '');
  try {
    const pool = await ensureAuditTable();
    if (!pool) {
      return isDevFallbackEnabled()
        ? readAuditFile().filter((log) => log.entityType === normalizedType && String(log.entityId) === normalizedId).slice(0, safeLimit)
        : [];
    }
    const [rows] = await pool.query(
      `SELECT id, entity_type, entity_id, action, created_by, before_json, after_json, changes_json, created_at
       FROM audit_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
      [normalizedType, normalizedId, safeLimit]
    );
    return rows.map((row) => ({
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      createdBy: row.created_by,
      before: row.before_json,
      after: row.after_json,
      changes: row.changes_json,
      createdAt: row.created_at
    }));
  } catch (error) {
    console.error('❌ Error listing entity audit logs:', error.message);
    return isDevFallbackEnabled()
      ? readAuditFile().filter((log) => log.entityType === normalizedType && String(log.entityId) === normalizedId).slice(0, safeLimit)
      : [];
  }
}

module.exports = { ensureAuditTable, logAudit, listAuditLogs, listAuditLogsForEntity };
