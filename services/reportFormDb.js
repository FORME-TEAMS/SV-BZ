const { getPool } = require('./db');
const { DEFAULT_CITY_SCOPE, normalizeCityName, cityKey } = require('./reportFormCityDirectory');
const { normalizeReportMachineNumber, duplicateMachinePattern } = require('./reportFormMachineNumber');
const { createHash } = require('crypto');
const { photoNames } = require('./reportFormDuplicateFiles');

function safeJsonParse(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (Array.isArray(value) || (typeof value === 'object' && value !== null)) return value;
  const text = String(value).trim();
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch (_error) {
    return fallback;
  }
}

async function isReady() {
  const pool = await getPool();
  return Boolean(pool);
}

const SUBMISSION_STATUSES = ['new', 'in_progress', 'done', 'rejected'];

function normalizeReportFormCity(city) {
  return normalizeCityName(city) || DEFAULT_CITY_SCOPE[0];
}

function shouldIncludeLegacyBlankCity(scope = [], city = '') {
  const defaultKey = cityKey(DEFAULT_CITY_SCOPE[0]);
  if (city) return cityKey(city) === defaultKey;
  return scope.some((item) => cityKey(item) === defaultKey);
}

function normalizeSubmissionStatus(value) {
  return SUBMISSION_STATUSES.includes(String(value || '')) ? String(value) : 'new';
}

async function insertSubmission(payload, executor) {
  const pool = executor || await getPool();
  if (!pool) return null;

  const {
    city = '',
    fio,
    machineNumber,
    category,
    description = '',
    online,
    photos = [],
    formListsSnapshot = {},
    createdAt,
    status = 'new',
    assignee = '',
    adminNote = '',
    statusHistory = [],
  } = payload;

  const [result] = await pool.query(
    `INSERT INTO report_form_submissions
      (city, fio, machine_number, category, description, online, photos_json, form_lists_snapshot_json, status, assignee, admin_note, status_history_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      normalizeReportFormCity(city),
      fio,
      machineNumber,
      category,
      description,
      online,
      JSON.stringify(photos),
      JSON.stringify(formListsSnapshot),
      normalizeSubmissionStatus(status),
      assignee,
      adminNote,
      JSON.stringify(statusHistory),
      createdAt || new Date(),
    ],
  );

  return result.insertId;
}

async function saveSubmissionDeduplicated(payload) {
  for (let attempt = 0; ; attempt++) {
    try { return await saveSubmissionDeduplicatedAttempt(payload); }
    catch (error) {
      if (attempt >= 2 || !['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) throw error;
    }
  }
}

async function saveSubmissionDeduplicatedAttempt(payload) {
  const pool = await getPool();
  if (!pool) throw new Error('Report database unavailable');
  const city = normalizeReportFormCity(payload.city);
  const machine = normalizeReportMachineNumber(payload.machineNumber);
  if (!machine || machine.length > 255) {
    const error = new Error('Некорректный номер аппарата'); error.status = 400; throw error;
  }
  const lockKey = createHash('sha256').update(JSON.stringify([city, machine])).digest('hex');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // The primary-key row lock covers even the first submission, when there is
    // no report row to lock yet. It is released by commit/rollback automatically.
    await connection.query(`INSERT INTO report_form_submission_locks (lock_key) VALUES (?)
      ON DUPLICATE KEY UPDATE touched_at = CURRENT_TIMESTAMP`, [lockKey]);
    const cityClause = shouldIncludeLegacyBlankCity([], city) ? "(city = ? OR city IS NULL OR city = '')" : 'city = ?';
    const [rows] = await connection.query(
      `SELECT id, machine_number, photos_json, form_lists_snapshot_json, created_at
         FROM report_form_submissions
        WHERE deleted_at IS NULL AND ${cityClause}
          AND created_at >= CURRENT_TIMESTAMP - INTERVAL 5 MINUTE AND created_at <= CURRENT_TIMESTAMP
          AND (machine_number = ? OR LOWER(machine_number) REGEXP ?)
        ORDER BY created_at ASC, id ASC FOR UPDATE`, [city, machine, duplicateMachinePattern(machine)]);
    const matches = rows.filter(row => normalizeReportMachineNumber(row.machine_number) === machine);
    if (!matches.length) {
      // Use the DB clock after acquiring the lock; photo processing and time
      // waiting for other submissions must not shorten the duplicate window.
      const [[clock]] = await connection.query('SELECT CURRENT_TIMESTAMP AS now');
      const submissionId = await insertSubmission({ ...payload, city, machineNumber: machine, createdAt: clock.now }, connection);
      await connection.commit();
      return { submissionId, deduplicated: false, removedCount: 0 };
    }
    const extras = matches.slice(1);
    const files = new Set([payload, ...extras].flatMap(photoNames));
    for (const filename of files) {
      await connection.query('INSERT IGNORE INTO report_form_duplicate_photo_cleanup (filename) VALUES (?)', [filename]);
    }
    for (const row of extras) {
      // Hard-delete duplicate snapshots, survey answers, status history and links.
      await connection.query('DELETE FROM report_form_submissions WHERE id = ?', [row.id]);
    }
    await connection.commit();
    return { submissionId: matches[0].id, deduplicated: true, removedCount: extras.length };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

async function cleanupDuplicatePhotos(rootDir) {
  const pool = await getPool();
  if (!pool) throw new Error('Report database unavailable');
  await require('./reportFormDuplicateFiles').drainDuplicatePhotoCleanup({ pool, rootDir });
}

async function listSubmissions(filters = {}) {
  const pool = await getPool();
  if (!pool) return null;

  const where = [];
  const params = [];

  const normalizedCityScope = Array.isArray(filters.cityScope) ? filters.cityScope.map(normalizeReportFormCity).filter(Boolean) : [];
  if (normalizedCityScope.length) {
    const placeholders = normalizedCityScope.map(() => '?').join(', ');
    if (shouldIncludeLegacyBlankCity(normalizedCityScope)) {
      where.push(`(city IN (${placeholders}) OR city IS NULL OR city = '')`);
    } else {
      where.push(`city IN (${placeholders})`);
    }
    params.push(...normalizedCityScope);
  }
  if (filters.city) {
    const normalizedCity = normalizeReportFormCity(filters.city);
    if (shouldIncludeLegacyBlankCity([], normalizedCity)) {
      where.push("(city = ? OR city IS NULL OR city = '')");
    } else {
      where.push('city = ?');
    }
    params.push(normalizedCity);
  }
  if (filters.category) {
    where.push('category = ?');
    params.push(filters.category);
  }
  if (filters.from) {
    where.push('DATE(created_at) >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('DATE(created_at) <= ?');
    params.push(filters.to);
  }
  if (filters.status) {
    where.push('status = ?');
    params.push(normalizeSubmissionStatus(filters.status));
  }
  if (filters.q) {
    where.push('(LOWER(CONCAT_WS(" ", city, fio, machine_number, category, description, online)) LIKE ?)');
    params.push(`%${String(filters.q).toLowerCase()}%`);
  }

  let baseWhere = ['deleted_at IS NULL'];
  const includeDeleted = String(filters.includeDeleted || 'active');
  if (includeDeleted === 'all') baseWhere = [];
  if (includeDeleted === 'deleted') baseWhere = ['deleted_at IS NOT NULL'];
  const sqlWhere = where.length ? baseWhere.concat(where) : baseWhere;

  const sortColumns = { createdAt: 'created_at', category: 'category', fio: 'fio' };
  const sortBy = sortColumns[String(filters.sortBy || '')] || 'created_at';
  const sortOrder = String(filters.sortOrder || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  let sql = `SELECT id, city, fio, machine_number, category, description, online, photos_json, form_lists_snapshot_json, status, assignee, admin_note, status_history_json, created_at, updated_at
               FROM report_form_submissions
               ${sqlWhere.length ? `WHERE ${sqlWhere.join(' AND ')}` : ''}
               ORDER BY ${sortBy} ${sortOrder}`;

  const limit = Number(filters.limit);
  const offset = Number(filters.offset);
  if (Number.isFinite(limit) && limit > 0) {
    sql += ' LIMIT ?';
    params.push(Math.min(limit, 500));
    if (Number.isFinite(offset) && offset >= 0) {
      sql += ' OFFSET ?';
      params.push(offset);
    }
  }

  const [rows] = await pool.query(sql, params);
  return rows.map((row) => ({
    id: row.id,
    city: normalizeReportFormCity(row.city),
    fio: row.fio,
    machineNumber: row.machine_number,
    category: row.category,
    description: row.description,
    online: row.online,
    photos: safeJsonParse(row.photos_json, []),
    formListsSnapshot: safeJsonParse(row.form_lists_snapshot_json, {}),
    status: normalizeSubmissionStatus(row.status),
    assignee: row.assignee || '',
    adminNote: row.admin_note || '',
    statusHistory: safeJsonParse(row.status_history_json, []),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  }));
}

async function findRecentDuplicates({ city, machineNumber, category } = {}) {
  const normalizedCity = normalizeReportFormCity(city);
  const machine = normalizeReportMachineNumber(machineNumber);
  const selectedCategory = String(category || '').trim();
  if (!machine || !selectedCategory || machine.length > 255 || selectedCategory.length > 255 || normalizedCity.length > 255) return [];
  const pool = await getPool();
  if (!pool) return null;
  const cityClause = shouldIncludeLegacyBlankCity([], normalizedCity) ? "(city = ? OR city IS NULL OR city = '')" : 'city = ?';
  const [rows] = await pool.query(
    `SELECT id, machine_number, category, status, created_at
       FROM report_form_submissions
      WHERE deleted_at IS NULL AND ${cityClause} AND category = ?
        AND (machine_number = ? OR LOWER(machine_number) REGEXP ?)
      ORDER BY created_at DESC, id DESC LIMIT 20`,
    [normalizedCity, selectedCategory, machine, duplicateMachinePattern(machine)]
  );
  // Keep normalization identical for new and historical numbers (e.g. 00077.0).
  return rows.filter(row => normalizeReportMachineNumber(row.machine_number) === machine).slice(0, 5).map(row => ({
    id: row.id,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    status: normalizeSubmissionStatus(row.status),
    category: row.category
  }));
}



async function getConfig() {
  const pool = await getPool();
  if (!pool) return null;

  const [rows] = await pool.query(`SELECT fio_options_json, fio_options_by_city_json, category_options_json, config_extra_json, is_disabled
                                   FROM report_form_config
                                   WHERE id = 1
                                   LIMIT 1`);
  if (!rows.length) return { fioOptions: [], categoryOptions: ['NRP', 'Другое'], isDisabled: false };

  const fioOptions = safeJsonParse(rows[0].fio_options_json, []);
  const fioOptionsByCity = safeJsonParse(rows[0].fio_options_by_city_json, null);
  const categoryOptions = safeJsonParse(rows[0].category_options_json, ['NRP', 'Другое']);
  const extra = safeJsonParse(rows[0].config_extra_json, {});

  return {
    fioOptions: Array.isArray(fioOptions) ? fioOptions : [],
    fioOptionsByCity: fioOptionsByCity && typeof fioOptionsByCity === 'object' && !Array.isArray(fioOptionsByCity) ? fioOptionsByCity : undefined,
    categoryOptions: Array.isArray(categoryOptions) ? categoryOptions : ['NRP', 'Другое'],
    offlineReasonOptions: Array.isArray(extra.offlineReasonOptions) ? extra.offlineReasonOptions : undefined,
    categoryRules: extra.categoryRules && typeof extra.categoryRules === 'object' && !Array.isArray(extra.categoryRules) ? extra.categoryRules : undefined,
    maintenance: extra.maintenance && typeof extra.maintenance === 'object' && !Array.isArray(extra.maintenance) ? extra.maintenance : undefined,
    isDisabled: Boolean(rows[0].is_disabled),
  };
}

async function saveConfig(config) {
  const pool = await getPool();
  if (!pool) return false;

  const fioOptions = Array.isArray(config?.fioOptions) ? config.fioOptions : [];
  const fioOptionsByCity = config?.fioOptionsByCity && typeof config.fioOptionsByCity === 'object' && !Array.isArray(config.fioOptionsByCity) ? config.fioOptionsByCity : {};
  const categoryOptions = Array.isArray(config?.categoryOptions) ? config.categoryOptions : ['NRP', 'Другое'];
  const isDisabled = config?.isDisabled ? 1 : 0;
  const extra = { offlineReasonOptions: config?.offlineReasonOptions || [], categoryRules: config?.categoryRules || {}, maintenance: config?.maintenance || {} };

  await pool.query(
    `INSERT INTO report_form_config (id, fio_options_json, fio_options_by_city_json, category_options_json, config_extra_json, is_disabled)
     VALUES (1, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       fio_options_json = VALUES(fio_options_json),
       fio_options_by_city_json = VALUES(fio_options_by_city_json),
       category_options_json = VALUES(category_options_json),
       config_extra_json = VALUES(config_extra_json),
       is_disabled = VALUES(is_disabled)`,
    [JSON.stringify(fioOptions), JSON.stringify(fioOptionsByCity), JSON.stringify(categoryOptions), JSON.stringify(extra), isDisabled],
  );

  return true;
}



async function getSubmissionById(id) {
  const pool = await getPool();
  if (!pool) return null;
  const [rows] = await pool.query(
    `SELECT id, city, fio, machine_number, category, description, online, photos_json, form_lists_snapshot_json, status, assignee, admin_note, status_history_json, created_at, updated_at
       FROM report_form_submissions
      WHERE id = ?
      LIMIT 1`,
    [id]
  );
  if (!rows.length) return null;
  return {
    id: rows[0].id,
    city: normalizeReportFormCity(rows[0].city),
    fio: rows[0].fio,
    machineNumber: rows[0].machine_number,
    category: rows[0].category,
    description: rows[0].description,
    online: rows[0].online,
    photos: safeJsonParse(rows[0].photos_json, []),
    formListsSnapshot: safeJsonParse(rows[0].form_lists_snapshot_json, {}),
    status: normalizeSubmissionStatus(rows[0].status),
    assignee: rows[0].assignee || '',
    adminNote: rows[0].admin_note || '',
    statusHistory: safeJsonParse(rows[0].status_history_json, []),
    createdAt: rows[0].created_at instanceof Date ? rows[0].created_at.toISOString() : rows[0].created_at,
    updatedAt: rows[0].updated_at instanceof Date ? rows[0].updated_at.toISOString() : rows[0].updated_at,
  };
}

async function updateSubmissionStatus(id, status, meta = {}) {
  const pool = await getPool();
  if (!pool) return null;
  const before = await getSubmissionById(id);
  if (!before) return null;
  const normalized = normalizeSubmissionStatus(status);
  const history = Array.isArray(before.statusHistory) ? before.statusHistory : [];
  history.push({ from: before.status, to: normalized, at: new Date().toISOString(), by: meta.updatedBy || '' });
  const [result] = await pool.query('UPDATE report_form_submissions SET status = ?, status_history_json = ? WHERE id = ? AND deleted_at IS NULL LIMIT 1', [normalized, JSON.stringify(history), id]);
  if (!result.affectedRows) return null;
  return getSubmissionById(id);
}

async function updateSubmissionDetails(id, details = {}) {
  const pool = await getPool();
  if (!pool) return null;
  const [result] = await pool.query('UPDATE report_form_submissions SET assignee = ?, admin_note = ? WHERE id = ? AND deleted_at IS NULL LIMIT 1', [String(details.assignee || '').trim(), String(details.adminNote || '').trim(), id]);
  if (!result.affectedRows) return null;
  return getSubmissionById(id);
}

async function deleteSubmission(id) {
  const pool = await getPool();
  if (!pool) return null;
  const [result] = await pool.query('UPDATE report_form_submissions SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL LIMIT 1', [id]);
  return result.affectedRows > 0;
}

module.exports = {
  isReady,
  insertSubmission,
  saveSubmissionDeduplicated,
  cleanupDuplicatePhotos,
  listSubmissions,
  findRecentDuplicates,
  getConfig,
  saveConfig,
  deleteSubmission,
  getSubmissionById,
  updateSubmissionStatus,
  SUBMISSION_STATUSES,
  normalizeReportFormCity,
};

