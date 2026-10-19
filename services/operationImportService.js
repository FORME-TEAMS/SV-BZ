const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { createReadStream } = require('fs');
const { getPool } = require('./db');
const { FIELDS } = require('./operationImportFormat');
const { logStructured } = require('./observability');
const EXTRA = ['status_kind','completed_at','region_key','franchisee_id','source_version','row_hash'];
const COLUMNS = [...FIELDS, ...EXTRA];
const JOB_FIELDS = "*, DATE_FORMAT(created_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS created_at, DATE_FORMAT(started_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS started_at, DATE_FORMAT(finished_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS finished_at";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function originalName(value) { const name = path.basename(String(value || 'operations.csv')); const decoded = Buffer.from(name,'latin1').toString('utf8'); return (/[\u0080-\u00ff]/.test(name) && !decoded.includes('�') ? decoded : name).slice(0,255); }
const PREPARED = /^([a-f0-9-]{36})\.([a-f0-9-]{36})\.jsonl(?:\.tmp)?$/;
const importDirectory = () => path.join(process.cwd(), 'data/.operation-imports');
async function database() {
  const pool = await getPool();
  if (!pool) throw Object.assign(new Error('Для статистики операций необходима подключённая база MySQL.'), { status: 503, code: 'IMPORT_DB_UNAVAILABLE' });
  return pool;
}
async function readiness() {
  const pool = await database();
  // Verify the migration before receiving a potentially large multipart body.
  await pool.query('SELECT id, request_key, checksum, state, summary_json FROM operation_imports LIMIT 0');
  await pool.query(`SELECT ${COLUMNS.join(',')}, import_id FROM operation_tasks LIMIT 0`);
  await pool.query(`SELECT import_id, ${COLUMNS.join(',')} FROM operation_import_rows LIMIT 0`);
  const directory = importDirectory();
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const probe = path.join(directory, crypto.randomUUID() + '.probe');
  try {
    const file = await fs.open(probe, 'wx', 0o600);
    try { await file.writeFile('ready'); await file.sync(); } finally { await file.close(); }
    const handle = await fs.open(directory, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
  } finally { await fs.rm(probe, { force: true }).catch(() => {}); }
  return { ready: true };
}
function publicJob(row) {
  const json = value => { try { return typeof value === 'string' ? JSON.parse(value) : value; } catch (_) { return null; } };
  const iso = value => value instanceof Date ? value.toISOString() : value;
  return { id: row.id, name: row.original_name, bytes: Number(row.file_bytes), state: row.state, phase: row.phase,
    totalRows: row.total_rows, processedRows: row.processed_rows, inserted: row.inserted_count, updated: row.updated_count,
    unchanged: row.unchanged_count, stale: row.stale_count, summary: json(row.summary_json), error: row.error_message,
    createdAt: iso(row.created_at), startedAt: iso(row.started_at), finishedAt: iso(row.finished_at) };
}
async function enqueue(file, requestKey, user) {
  if (!UUID.test(requestKey || '')) throw Object.assign(new Error('Некорректный ключ загрузки'), { status: 400 });
  const checksum = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file.path)) checksum.update(chunk);
  const hash = checksum.digest('hex'), pool = await database(), connection = await pool.getConnection();
  let locked = false;
  try {
    const [[lock]] = await connection.query("SELECT GET_LOCK('money_operation_enqueue', 5) AS acquired");
    if (Number(lock.acquired) !== 1) throw Object.assign(new Error('Очередь загрузок занята. Повторите запрос.'), { status: 503 });
    locked = true;
    const [[previous]] = await connection.query(`SELECT ${JOB_FIELDS} FROM operation_imports WHERE request_key = ?`, [requestKey]);
    if (previous) {
      if (previous.checksum !== hash) throw Object.assign(new Error('Ключ загрузки использован для другого файла'), { status: 409 });
      return { job: publicJob(previous), retained: false };
    }
    const [[queue]] = await connection.query("SELECT COUNT(*) AS count FROM operation_imports WHERE state IN ('queued','processing')");
    if (Number(queue.count) >= 5) throw Object.assign(new Error('В очереди уже пять файлов. Дождитесь завершения обработки.'), { status: 429 });
    const id = crypto.randomUUID();
    await connection.query(`INSERT INTO operation_imports
      (id, request_key, owner_login, original_name, file_name, checksum, file_bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))`, [id, requestKey, String(user?.login || '').slice(0,128), originalName(file.originalname), path.basename(file.path), hash, file.size]);
    const [[job]] = await connection.query(`SELECT ${JOB_FIELDS} FROM operation_imports WHERE id = ?`, [id]);
    return { job: publicJob(job), retained: true };
  } finally { if (locked) await connection.query("SELECT RELEASE_LOCK('money_operation_enqueue')").catch(() => {}); connection.release(); }
}
async function jobs(id) {
  const pool = await database();
  if (id && !UUID.test(id)) throw Object.assign(new Error('Загрузка не найдена'), { status: 404 });
  const [rows] = await pool.query(`SELECT ${JOB_FIELDS} FROM operation_imports ` + (id ? 'WHERE id = ?' : 'ORDER BY created_at DESC LIMIT 20'), id ? [id] : []);
  if (id && !rows.length) throw Object.assign(new Error('Загрузка не найдена'), { status: 404 });
  return id ? publicJob(rows[0]) : rows.map(publicJob);
}
async function byRequest(key) {
  if (!UUID.test(key || '')) throw Object.assign(new Error('Загрузка не найдена'), { status: 404 });
  const pool = await database();
  const [[job]] = await pool.query(`SELECT ${JOB_FIELDS} FROM operation_imports WHERE request_key = ?`, [key]);
  if (!job) throw Object.assign(new Error('Загрузка не найдена'), { status: 404 });
  return publicJob(job);
}
async function removeUnreferenced(file) {
  try {
    const pool = await database();
    const [[row]] = await pool.query("SELECT COUNT(*) AS count FROM operation_imports WHERE file_name = ? AND state IN ('queued','processing')", [path.basename(file)]);
    if (!Number(row.count)) await fs.rm(file, { force: true });
  } catch (_) { /* Retain on uncertainty; cleanup resolves orphan files after 24 hours. */ }
}
async function cleanOrphans() {
  const directory = importDirectory(), pool = await database();
  await pool.query("DELETE FROM operation_import_rows WHERE import_id IN (SELECT id FROM operation_imports WHERE state IN ('done','failed')) LIMIT 5000");
  const [jobs] = await pool.query("SELECT id, file_name FROM operation_imports WHERE state IN ('queued','processing')");
  const pending = new Set(jobs.map(job=>job.id));
  const retained = new Set(jobs.flatMap(job => [job.file_name, job.id + '.jsonl', job.id + '.jsonl.tmp']));
  for (const name of await fs.readdir(directory).catch(() => [])) {
    const prepared = name.match(PREPARED);
    if (retained.has(name) || (prepared && pending.has(prepared[1])) || (!prepared && !/^[a-f0-9-]{36}\.(csv|jsonl|jsonl\.tmp)$/.test(name))) continue;
    const file = path.join(directory, name), stat = await fs.stat(file).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > 86400000) await fs.rm(file, { force: true }).catch(() => {});
  }
}
async function stageBatch(connection, jobId, batch, processed) {
  await connection.beginTransaction();
  try {
    await connection.query(`INSERT INTO operation_import_rows (import_id, ${COLUMNS.join(',')}) VALUES ?`, [batch.map(row => [jobId, ...COLUMNS.map(column => row[column])])]);
    await connection.query("UPDATE operation_imports SET phase = 'writing', processed_rows = ? WHERE id = ?", [processed, jobId]);
    await connection.commit();
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
}
async function mergeStaged(connection, id) {
  await connection.beginTransaction();
  try {
    const [[counts]] = await connection.query(`SELECT
      COALESCE(SUM(t.task_id IS NULL),0) AS inserted,
      COALESCE(SUM(t.task_id IS NOT NULL AND s.source_version >= t.source_version AND s.row_hash <> t.row_hash),0) AS updated,
      COALESCE(SUM(t.task_id IS NOT NULL AND s.source_version >= t.source_version AND s.row_hash = t.row_hash),0) AS unchanged,
      COALESCE(SUM(t.task_id IS NOT NULL AND s.source_version < t.source_version),0) AS stale
      FROM operation_import_rows s LEFT JOIN operation_tasks t ON t.task_id = s.task_id WHERE s.import_id = ?`, [id]);
    const condition = 'VALUES(source_version) >= operation_tasks.source_version AND VALUES(row_hash) <> operation_tasks.row_hash';
    // source_version is assigned before row_hash: every condition still sees the old hash.
    const updates = [...COLUMNS.filter(column => !['task_id','source_version','row_hash'].includes(column)), 'import_id']
      .map(column => `${column} = IF(${condition}, VALUES(${column}), operation_tasks.${column})`);
    updates.push(`updated_at = IF(${condition}, UTC_TIMESTAMP(6), operation_tasks.updated_at)`);
    updates.push(`source_version = IF(${condition}, VALUES(source_version), operation_tasks.source_version)`);
    updates.push(`row_hash = IF(${condition}, VALUES(row_hash), operation_tasks.row_hash)`);
    await connection.query({ sql: `INSERT INTO operation_tasks (${COLUMNS.join(',')}, import_id, updated_at)
      SELECT ${COLUMNS.join(',')}, import_id, UTC_TIMESTAMP(6) FROM operation_import_rows WHERE import_id = ? ORDER BY task_id
      ON DUPLICATE KEY UPDATE ${updates.join(', ')}`, timeout: 120000 }, [id]);
    await connection.query(`UPDATE operation_imports SET state = 'done', phase = 'done',
      inserted_count = ?, updated_count = ?, unchanged_count = ?, stale_count = ?, finished_at = UTC_TIMESTAMP(6), error_message = NULL WHERE id = ?`, [counts.inserted, counts.updated, counts.unchanged, counts.stale, id]);
    await connection.commit();
    return counts;
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
}
async function cleanup(job, pool) {
  const names = await fs.readdir(importDirectory()).catch(()=>[]);
  for (const name of names) {
    const prepared = name.match(PREPARED);
    if (!(name === job.file_name || name === job.id + '.jsonl' || name === job.id + '.jsonl.tmp' || prepared?.[1] === job.id)) continue;
    await fs.rm(path.join(importDirectory(), name), { force: true }).catch(() => {});
  }
  await pool.query('DELETE FROM operation_import_rows WHERE import_id = ?', [job.id]).catch(() => {});
}
async function runNext({ pool: suppliedPool, prepare } = {}) {
  const pool = suppliedPool || await database(), connection = await pool.getConnection();
  let acquired = false, job, terminal = false, lockOwner, preparedFile;
  try {
    const [[lock]] = await connection.query("SELECT GET_LOCK('money_operation_import', 0) AS acquired, CONNECTION_ID() AS connection_id");
    if (Number(lock.acquired) !== 1) return false;
    acquired = true; lockOwner = Number(lock.connection_id);
    const [[candidate]] = await connection.query("SELECT * FROM operation_imports WHERE state IN ('queued','processing') ORDER BY created_at, id LIMIT 1");
    if (!candidate) return false;
    job = candidate;
    if (!UUID.test(job.id) || !/^[a-f0-9-]{36}\.csv$/.test(job.file_name)) throw Error('Некорректная запись загрузки');
    await connection.query("UPDATE operation_imports SET state = 'processing', phase = 'parsing', processed_rows = 0, started_at = COALESCE(started_at, UTC_TIMESTAMP(6)) WHERE id = ?", [job.id]);
    await connection.query('DELETE FROM operation_import_rows WHERE import_id = ?', [job.id]);
    const output = preparedFile = path.join(importDirectory(), job.id + '.' + crypto.randomUUID() + '.jsonl');
    const workerInput = { file: path.join(importDirectory(), job.file_name), output, checksum: job.checksum, dataDir: path.join(process.cwd(), 'data') };
    const summary = prepare ? await prepare(workerInput) : await require('./backgroundQueue').runBackground(path.join(__dirname, 'operationImportWorker.js'), workerInput);
    await connection.query("UPDATE operation_imports SET total_rows = ?, summary_json = ?, phase = 'writing' WHERE id = ?", [summary.uniqueRows, JSON.stringify(summary), job.id]);
    const input = createReadStream(output), lines = readline.createInterface({ input, crlfDelay: Infinity });
    let batch = [], processed = 0, batchBytes = 0;
    try {
      for await (const line of lines) {
        if (!line) continue;
        batch.push(JSON.parse(line)); processed++; batchBytes += Buffer.byteLength(line,'utf8');
        if (batch.length === 200 || batchBytes >= 512 * 1024) { await stageBatch(connection, job.id, batch, processed); batch = []; batchBytes = 0; }
      }
      if (batch.length) await stageBatch(connection, job.id, batch, processed);
    } finally { lines.close(); input.destroy(); }
    if (processed !== Number(summary.uniqueRows)) throw Error('Подготовленный файл неполон. Повторите загрузку.');
    await connection.query("UPDATE operation_imports SET phase = 'merging' WHERE id = ?", [job.id]);
    await mergeStaged(connection, job.id); terminal = true;
    logStructured('info', 'operation_import_done', { importId: job.id, rows: processed });
    return true;
  } catch (error) {
    if (!job) throw error;
    // A lost COMMIT acknowledgement must not turn an already committed import into a failure.
    try {
      const [[state]] = await pool.query('SELECT state FROM operation_imports WHERE id = ?', [job.id]);
      if (['done','failed'].includes(state?.state)) terminal = true;
      else {
        const [[lock]] = await pool.query("SELECT IS_USED_LOCK('money_operation_import') AS owner");
        // A process whose connection died must not fail/clean up a job recovered by another process.
        if (Number(lock.owner) === lockOwner) {
          await pool.query("UPDATE operation_imports SET state = 'failed', phase = 'failed', error_message = ?, finished_at = UTC_TIMESTAMP(6) WHERE id = ? AND state <> 'done'", [error.status === 400 ? error.message.slice(0,8000) : 'Обработка не завершена. Данные прежней базы сохранены; повторите загрузку. Код: ' + (error.code || 'IMPORT_FAILED'), job.id]);
          terminal = true;
        }
      }
    } catch (_) { /* Leave processing durable: a fresh connection/next process resolves the outcome. */ }
    logStructured('error', 'operation_import_failed', { importId: job.id, code: error.code || 'IMPORT_FAILED' });
    return true;
  } finally {
    if (acquired) await connection.query("SELECT RELEASE_LOCK('money_operation_import')").catch(() => {});
    connection.release();
    if (preparedFile) await Promise.all([preparedFile, preparedFile+'.tmp'].map(file=>fs.rm(file,{force:true}).catch(()=>{})));
    if (terminal && job) await cleanup(job, pool);
  }
}
let running = false, timer, lastClean = 0;
async function tick() {
  if (running) return;
  running = true;
  try { if (Date.now() - lastClean > 3600000) { await cleanOrphans(); lastClean = Date.now(); } if (await runNext()) setTimeout(tick, 100).unref(); }
  catch (error) { if (error.code !== 'IMPORT_DB_UNAVAILABLE') logStructured('warn', 'operation_import_worker_unavailable', { code: error.code || 'DB_UNAVAILABLE' }); }
  finally { running = false; }
}
function startImportWorker() { if (!timer) { timer = setInterval(tick, 15000); timer.unref(); void tick(); } return timer; }
function kickImportWorker() { startImportWorker(); void tick(); }
module.exports = { readiness, COLUMNS, byRequest, removeUnreferenced, cleanOrphans, importDirectory, database, enqueue, jobs, runNext, stageBatch, mergeStaged, startImportWorker, kickImportWorker, publicJob };
