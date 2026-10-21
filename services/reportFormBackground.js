const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
function auditRecord(payload, result) {
  const action = result.replayed ? 'replay_confirmed' : result.deduplicated ? 'duplicate_discarded' : 'accepted';
  return { entityType: 'report_form_public_submit', entityId: action, action, createdBy: payload.auditCreatedBy || '',
    after: { city: payload.city, fio: payload.fio, category: payload.category, machineNumber: payload.machineNumber,
      photos: payload.photos?.length || 0, submissionId: result.submissionId, removedCount: result.removedCount || 0 } };
}
async function queueSubmissionAudit(executor, payload, result) {
  await executor.query('INSERT INTO report_form_audit_outbox (payload) VALUES (?)', [JSON.stringify(auditRecord(payload, result))]);
}
async function queueJsonAudit(root, payload, result) {
  const dir = path.join(root, 'data/.report-form-audit'); await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, randomUUID() + '.json');
  await fs.writeFile(file + '.tmp', JSON.stringify(auditRecord(payload, result))); await fs.rename(file + '.tmp', file);
}
async function drainAudits(pool, root) {
  if (!pool) {
    const dir = path.join(root, 'data/.report-form-audit');
    const names = await fs.readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    let delivered = 0;
    for (const name of names.filter(name => /^[a-f0-9-]{36}\.json$/.test(name)).slice(0, 50)) {
      const file = path.join(dir, name), record = JSON.parse(await fs.readFile(file, 'utf8'));
      if (await require('./auditService').logAudit(record)) { await fs.rm(file, { force: true }); delivered++; }
    }
    return delivered === 50;
  }
  await require('./auditService').ensureAuditTable();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query('SELECT id, payload, created_at FROM report_form_audit_outbox ORDER BY id LIMIT 50 FOR UPDATE');
    for (const row of rows) {
      const record = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      await connection.query('INSERT INTO audit_logs (entity_type, entity_id, action, created_by, before_json, after_json, changes_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [record.entityType, String(record.entityId), record.action, record.createdBy, 'null', JSON.stringify(record.after), '[]', row.created_at || new Date()]);
      await connection.query('DELETE FROM report_form_audit_outbox WHERE id = ?', [row.id]);
    }
    await connection.commit(); return rows.length === 50;
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
const flights = new Map();
function scheduleReportBackground({ pool = null, root = process.cwd() } = {}) {
  const key = path.resolve(root) + (pool ? ':db' : ':json');
  if (flights.has(key)) { flights.get(key).again = true; return; }
  const job = { again: false }; flights.set(key, job);
  setImmediate(async () => {
    try {
      do {
        job.again = false;
        if (await drainAudits(pool, root).catch(error => { console.error('Report audit retry:', error.code || error.message); return false; })) job.again = true;
        await require('./reportFormDuplicateFiles').drainDuplicatePhotoCleanup({ pool, rootDir: root });
      } while (job.again);
    } catch (error) { console.error('Report background retry:', error.code || error.message); }
    finally { flights.delete(key); }
  });
}
module.exports = { queueSubmissionAudit, queueJsonAudit, scheduleReportBackground, drainAudits };
