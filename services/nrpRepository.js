const { getPool, isDevFallbackEnabled } = require('./db');
const { cityKey } = require('./cityDirectory');
const {
  readNrpRecords,
  saveNrpRecords,
  sortNrpRecords,
  normalizeRecord,
  appendNewByDisplayNumber
} = require('./nrpService');


const MAX_NRP_PAGE_SIZE = 500;
const TAB_STATUSES = {
  tracker: 'tracker',
  pending_tracker: 'pending_tracker',
  observed: 'observed',
  important: 'important',
  archived: 'archived',
  warehouse: 'warehouse',
  unprocessed: 'new',
  all: ''
};
const SEARCH_COLUMNS = ['display_number', 'place_name', 'address', 'city', 'reason', 'tracker', 'status', 'franchisee_name', 'b2b', 'created_by'];

function normalizeListParams({ page = 1, size = 200, tab = 'tracker', query = '', cityScope = [], createdBy = '', category = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.max(1, Math.min(MAX_NRP_PAGE_SIZE, Number(size) || 200));
  const safeTab = Object.prototype.hasOwnProperty.call(TAB_STATUSES, tab) ? tab : 'tracker';
  return { page: safePage, size: safeSize, tab: safeTab, query: String(query || '').trim(), cityScope: Array.isArray(cityScope) ? cityScope : [], createdBy: String(createdBy || '').trim(), category: String(category || '').trim() };
}

function statusForTab(tab) {
  return Object.prototype.hasOwnProperty.call(TAB_STATUSES, tab) ? TAB_STATUSES[tab] : TAB_STATUSES.tracker;
}

function recordCityAllowed(record, cityScope = []) {
  if (!Array.isArray(cityScope) || !cityScope.length) return true;
  const allowed = new Set(cityScope.map(cityKey));
  return allowed.has(cityKey(record.city));
}

function matchesTab(record, tab, query = '') {
  if (query) return true;
  const status = statusForTab(tab);
  if (!status) return true;
  return (record.processingStatus || '') === status;
}

function matchesSearch(record, query = '') {
  if (!query) return true;
  const normalized = query.toLowerCase();
  return [record.displayNumber, record.placeName, record.address, record.city, record.reason, record.tracker, record.status, record.franchiseeName, record.b2b, record.createdBy]
    .map((value) => String(value || '').toLowerCase())
    .join(' ')
    .includes(normalized);
}

function matchesCreatedBy(record, createdBy = '') {
  const normalized = String(createdBy || '').trim();
  if (!normalized) return true;
  return String(record?.createdBy || '').trim() === normalized;
}

function matchesCategory(record, category = '') {
  const normalized = String(category || '').trim();
  if (!normalized || !Object.values(TAB_STATUSES).includes(normalized)) return true;
  return (record.processingStatus || '') === normalized;
}

function buildWhere({ tab, query, includeDeleted = false, cityScope = [], createdBy = '', category = '' }) {
  const clauses = [];
  const params = [];
  if (!includeDeleted) clauses.push('deleted_at IS NULL');
  if (Array.isArray(cityScope) && cityScope.length) {
    clauses.push(`city IN (${cityScope.map(() => '?').join(', ')})`);
    params.push(...cityScope);
  }
  if (createdBy) {
    clauses.push('created_by = ?');
    params.push(createdBy);
  }
  if (category && Object.values(TAB_STATUSES).includes(category)) {
    if (category) {
      clauses.push('processing_status = ?');
      params.push(category);
    }
  }
  const tabStatus = statusForTab(tab);
  if (!query && tabStatus) {
    clauses.push('processing_status = ?');
    params.push(tabStatus);
  } else if (query) {
    const like = `%${query}%`;
    clauses.push(`(${SEARCH_COLUMNS.map((column) => `${column} LIKE ?`).join(' OR ')})`);
    SEARCH_COLUMNS.forEach(() => params.push(like));
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}


function responseFilters(params) {
  const filters = { tab: params.tab, query: params.query };
  if (params.createdBy) filters.createdBy = params.createdBy;
  if (params.category) filters.category = params.category;
  return filters;
}

function emptyCounts() {
  return { tracker: 0, pending_tracker: 0, observed: 0, important: 0, archived: 0, warehouse: 0, unprocessed: 0 };
}

function countableRecords(records, params = {}) {
  return (records || []).filter((record) => recordCityAllowed(record, params.cityScope) && matchesCreatedBy(record, params.createdBy));
}

function countsFromRecords(records, params = {}) {
  return countableRecords(records, params).reduce((counts, record) => {
    const status = record.processingStatus || 'new';
    const tab = Object.entries(TAB_STATUSES).find(([, value]) => value && value === status)?.[0];
    if (tab) counts[tab] += 1;
    return counts;
  }, emptyCounts());
}

function buildCountsWhere({ cityScope = [], createdBy = '' } = {}) {
  const clauses = ['deleted_at IS NULL'];
  const params = [];
  if (Array.isArray(cityScope) && cityScope.length) {
    clauses.push(`city IN (${cityScope.map(() => '?').join(', ')})`);
    params.push(...cityScope);
  }
  if (createdBy) {
    clauses.push('created_by = ?');
    params.push(createdBy);
  }
  return { where: `WHERE ${clauses.join(' AND ')}`, params };
}

async function countTabs(pool, params = {}) {
  const counts = emptyCounts();
  const { where, params: whereParams } = buildCountsWhere(params);
  const [rows] = await pool.query(`SELECT processing_status, COUNT(*) AS count FROM nrp_records ${where} GROUP BY processing_status`, whereParams);
  rows.forEach((row) => {
    const tab = Object.entries(TAB_STATUSES).find(([, status]) => status && status === row.processing_status)?.[0];
    if (tab) counts[tab] = Number(row.count || 0);
  });
  return counts;
}

async function listPage(options = {}) {
  const params = normalizeListParams(options);
  const pool = await getRepositoryPool();
  if (!pool) {
    const all = await listActiveRecords({ sorted: false });
    const filtered = all.filter((record) => recordCityAllowed(record, params.cityScope) && matchesCreatedBy(record, params.createdBy) && matchesCategory(record, params.category) && matchesTab(record, params.tab, params.query) && matchesSearch(record, params.query));
    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / params.size));
    const page = Math.min(params.page, pages);
    const offset = (page - 1) * params.size;
    return { items: filtered.slice(offset, offset + params.size), page, size: params.size, total, pages, filters: responseFilters(params), counts: countsFromRecords(all, params) };
  }
  const { where, params: whereParams } = buildWhere(params);
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM nrp_records ${where}`, whereParams);
  const safeTotal = Number(total || 0);
  const pages = Math.max(1, Math.ceil(safeTotal / params.size));
  const page = Math.min(params.page, pages);
  const offset = (page - 1) * params.size;
  const [rows] = await pool.query(
    `SELECT * FROM nrp_records ${where} ORDER BY updated_at DESC, created_at DESC, display_number ASC LIMIT ? OFFSET ?`,
    [...whereParams, params.size, offset]
  );
  return { items: rows.map(rowToRecord), page, size: params.size, total: safeTotal, pages, filters: responseFilters(params), counts: await countTabs(pool, params) };
}


async function listCreators(options = {}) {
  const params = normalizeListParams({ ...options, page: 1, size: MAX_NRP_PAGE_SIZE, tab: 'all' });
  const pool = await getRepositoryPool();
  if (!pool) {
    const creators = new Set();
    (await listActiveRecords({ sorted: false }))
      .filter((record) => recordCityAllowed(record, params.cityScope))
      .forEach((record) => {
        const login = String(record.createdBy || '').trim();
        if (login) creators.add(login);
      });
    return Array.from(creators).sort((a, b) => a.localeCompare(b, 'ru'));
  }
  const clauses = ['deleted_at IS NULL', "created_by <> ''"];
  const queryParams = [];
  if (Array.isArray(params.cityScope) && params.cityScope.length) {
    clauses.push(`city IN (${params.cityScope.map(() => '?').join(', ')})`);
    queryParams.push(...params.cityScope);
  }
  const [rows] = await pool.query(`SELECT DISTINCT created_by FROM nrp_records WHERE ${clauses.join(' AND ')} ORDER BY created_by ASC`, queryParams);
  return rows.map((row) => String(row.created_by || '').trim()).filter(Boolean);
}

async function listForExport(options = {}) {
  const params = normalizeListParams({ ...options, size: MAX_NRP_PAGE_SIZE });
  const pool = await getRepositoryPool();
  if (!pool) {
    const all = await listActiveRecords({ sorted: false });
    return all.filter((record) => recordCityAllowed(record, params.cityScope) && matchesCreatedBy(record, params.createdBy) && matchesCategory(record, params.category) && matchesTab(record, params.tab, params.query) && matchesSearch(record, params.query));
  }
  const { where, params: whereParams } = buildWhere(params);
  const [rows] = await pool.query(`SELECT * FROM nrp_records ${where} ORDER BY updated_at DESC, created_at DESC, display_number ASC`, whereParams);
  return rows.map(rowToRecord);
}

const NRP_COLUMNS = [
  'display_number', 'place_name', 'address', 'city', 'vending_type', 'cells_total',
  'last_disconnection', 'days_offline', 'franchisee_name', 'b2b', 'reason',
  'tracker', 'status', 'processing_status', 'report_date', 'is_new',
  'is_important', 'is_tracker_task', 'is_observed', 'created_by', 'deleted_at', 'deleted_by'
];

class NrpConflictError extends Error {
  constructor(message = 'Конфликт версии записи') {
    super(message);
    this.status = 409;
    this.code = 'NRP_VERSION_CONFLICT';
  }
}

function formatDbDate(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function recordVersion(record) {
  return formatDbDate(record?.updatedAt || record?.updated_at || record?.updatedAtRaw);
}

function rowToRecord(row = {}) {
  const normalized = normalizeRecord({
    placeName: row.place_name,
    address: row.address,
    displayNumber: row.display_number,
    city: row.city,
    vendingType: row.vending_type,
    cellsTotal: row.cells_total,
    lastDisconnection: row.last_disconnection,
    daysOffline: row.days_offline,
    franchiseeName: row.franchisee_name,
    b2b: row.b2b,
    reason: row.reason,
    tracker: row.tracker,
    status: row.status,
    processingStatus: row.processing_status,
    reportDate: row.report_date,
    isNew: row.is_new,
    isImportant: row.is_important,
    isTrackerTask: row.is_tracker_task,
    isObserved: row.is_observed,
    createdBy: row.created_by,
    deletedAt: row.deleted_at,
    deletedBy: row.deleted_by
  });
  const updatedAt = formatDbDate(row.updated_at);
  return { ...normalized, createdAt: formatDbDate(row.created_at), updatedAt, version: updatedAt };
}

function recordValues(record) {
  const r = normalizeRecord(record);
  return [
    r.displayNumber,
    r.placeName || '',
    r.address || '',
    r.city || '76663cd1-710b-490f-aabc-997660fee3f7',
    r.vendingType || '',
    r.cellsTotal || '',
    r.lastDisconnection || '',
    r.daysOffline || '',
    r.franchiseeName || '',
    r.b2b || '',
    r.reason || '',
    r.tracker || '',
    r.status || '',
    r.processingStatus || 'new',
    r.reportDate || '',
    Number(Boolean(r.isNew)),
    Number(Boolean(r.isImportant)),
    Number(Boolean(r.isTrackerTask)),
    Number(Boolean(r.isObserved)),
    r.createdBy || '',
    r.deletedAt || null,
    r.deletedBy || null
  ];
}

async function getRepositoryPool() {
  const pool = await getPool();
  if (!pool && !isDevFallbackEnabled()) throw new Error('DB not connected; JSON fallback disabled outside dev mode');
  return pool;
}

async function queryActive(pool, displayNumber) {
  const [rows] = await pool.query('SELECT * FROM nrp_records WHERE display_number = ? AND deleted_at IS NULL LIMIT 1', [displayNumber]);
  return rows[0] ? rowToRecord(rows[0]) : null;
}

async function queryAny(pool, displayNumber) {
  const [rows] = await pool.query('SELECT * FROM nrp_records WHERE display_number = ? LIMIT 1', [displayNumber]);
  return rows[0] ? rowToRecord(rows[0]) : null;
}

async function listRecords({ includeDeleted = false, sorted = true, cityScope = [], numbersOnly = false } = {}) {
  const pool = await getRepositoryPool();
  if (!pool) {
    const records = (await readNrpRecords({ includeDeleted })).filter(record => recordCityAllowed(record, cityScope)).map((record) => {
      const normalized = normalizeRecord(record);
      const updatedAt = record.updatedAt || record.version || '';
      return { ...normalized, updatedAt, version: updatedAt };
    });
    return sorted ? sortNrpRecords(records) : records;
  }
  const { where, params } = buildWhere({ tab: 'all', includeDeleted, cityScope });
  const sql = `SELECT ${numbersOnly ? 'display_number, city' : '*'} FROM nrp_records ${where}${sorted ? ' ORDER BY created_at DESC' : ''}`;
  const [rows] = await pool.query(sql, params);
  const records = rows.map(rowToRecord);
  return sorted ? sortNrpRecords(records) : records;
}

async function listActiveRecords(options = {}) {
  return listRecords({ ...options, includeDeleted: false });
}

async function listAllRecords(options = {}) {
  return listRecords({ ...options, includeDeleted: true });
}

async function findActiveByDisplayNumber(displayNumber) {
  const normalizedDisplayNumber = String(displayNumber || '').trim();
  if (!normalizedDisplayNumber) return null;
  const pool = await getRepositoryPool();
  if (!pool) return (await listActiveRecords({ sorted: false })).find((record) => record.displayNumber === normalizedDisplayNumber) || null;
  return queryActive(pool, normalizedDisplayNumber);
}

async function createRecord(input) {
  const record = normalizeRecord(input);
  const pool = await getRepositoryPool();
  if (!pool) {
    const records = await readNrpRecords({ includeDeleted: true });
    if (records.some((item) => item.displayNumber === record.displayNumber && !item.deletedAt)) {
      const error = new Error(`Аппарат ${record.displayNumber} уже есть в базе`);
      error.status = 409;
      throw error;
    }
    const now = new Date().toISOString();
    const next = { ...record, updatedAt: now, version: now };
    await saveNrpRecords([next, ...records.filter((item) => item.displayNumber !== record.displayNumber)]);
    return next;
  }
  const existing = await queryAny(pool, record.displayNumber);
  if (existing && !existing.deletedAt) {
    const error = new Error(`Аппарат ${record.displayNumber} уже есть в базе`);
    error.status = 409;
    throw error;
  }
  if (existing?.deletedAt) {
    await updateRecord(record.displayNumber, { ...record, deletedAt: '', deletedBy: '' }, { includeDeleted: true });
    return findActiveByDisplayNumber(record.displayNumber);
  }
  await pool.query(`INSERT INTO nrp_records (${NRP_COLUMNS.join(', ')}) VALUES (${NRP_COLUMNS.map(() => '?').join(', ')})`, recordValues(record));
  return findActiveByDisplayNumber(record.displayNumber);
}

function assertExpectedVersion(current, expectedVersion) {
  const expected = String(expectedVersion || '').replace(/^W\//, '').replace(/^"|"$/g, '').trim();
  if (expected && expected !== recordVersion(current)) throw new NrpConflictError('Запись была изменена другим пользователем. Обновите данные и повторите действие.');
}

async function updateRecord(displayNumber, patch, { expectedVersion = '', includeDeleted = false } = {}) {
  const normalizedDisplayNumber = String(displayNumber || '').trim();
  const pool = await getRepositoryPool();
  if (!pool) {
    const records = await readNrpRecords({ includeDeleted: true });
    const idx = records.findIndex((record) => record.displayNumber === normalizedDisplayNumber && (includeDeleted || !record.deletedAt));
    if (idx === -1) return null;
    const current = records[idx];
    assertExpectedVersion(current, expectedVersion);
    const updatedAt = new Date().toISOString();
    const updated = { ...normalizeRecord({ ...current, ...patch, displayNumber: normalizedDisplayNumber }), updatedAt, version: updatedAt };
    records[idx] = updated;
    await saveNrpRecords(records);
    return updated;
  }
  const current = includeDeleted ? await queryAny(pool, normalizedDisplayNumber) : await queryActive(pool, normalizedDisplayNumber);
  if (!current) return null;
  assertExpectedVersion(current, expectedVersion);
  const updated = normalizeRecord({ ...current, ...patch, displayNumber: normalizedDisplayNumber });
  const assignments = NRP_COLUMNS.slice(1).map((column) => `${column} = ?`).join(', ');
  // Validate the optimistic-lock token against the freshly loaded record above,
  // but do not reuse the ISO token in SQL. MySQL may return updated_at as a Date
  // and reject the same instant when it is sent back as an ISO string, causing
  // false 409 conflicts for the owner/admin who just opened the edit form.
  await pool.query(`UPDATE nrp_records SET ${assignments} WHERE display_number = ?`, [...recordValues(updated).slice(1), normalizedDisplayNumber]);
  return includeDeleted ? queryAny(pool, normalizedDisplayNumber) : queryActive(pool, normalizedDisplayNumber);
}

async function softDeleteRecord(displayNumber, deletedBy) {
  const current = await findActiveByDisplayNumber(displayNumber);
  if (!current) return null;
  return updateRecord(displayNumber, { deletedAt: new Date().toISOString(), deletedBy }, { includeDeleted: true });
}

async function restoreRecord(displayNumber) {
  return updateRecord(displayNumber, { deletedAt: '', deletedBy: '' }, { includeDeleted: true });
}

async function appendNewRecords(incomingRecords, createdBy) {
  const pool = await getRepositoryPool();
  if (!pool) {
    const existing = await readNrpRecords({ includeDeleted: true });
    const result = appendNewByDisplayNumber(existing, incomingRecords, createdBy);
    await saveNrpRecords(result.records);
    return { ...result, total: result.records.length, existing };
  }
  const connection = typeof pool.getConnection === 'function' ? await pool.getConnection() : pool;
  const run = (sql, params) => connection.query(sql, params);
  try {
    if (connection.beginTransaction) await connection.beginTransaction();
    const [rows] = await run('SELECT display_number FROM nrp_records', []);
    const seen = new Set(rows.map((row) => String(row.display_number || '').trim()).filter(Boolean));
    const added = [];
    let duplicateCount = 0;
    incomingRecords.map(normalizeRecord).forEach((incoming) => {
      if (!incoming.displayNumber) return;
      if (seen.has(incoming.displayNumber)) {
        duplicateCount += 1;
        return;
      }
      seen.add(incoming.displayNumber);
      added.push(normalizeRecord({ ...incoming, processingStatus: incoming.tracker ? 'tracker' : 'new', createdBy }));
    });
    if (added.length) {
      await run(`INSERT INTO nrp_records (${NRP_COLUMNS.join(', ')}) VALUES ?`, [added.map(recordValues)]);
    }
    if (connection.commit) await connection.commit();
    return { addedCount: added.length, duplicateCount, total: seen.size };
  } catch (error) {
    if (connection.rollback) await connection.rollback();
    throw error;
  } finally {
    if (connection !== pool && connection.release) connection.release();
  }
}

async function getStorageStatus() {
  const { getNrpStorageStatus } = require('./nrpService');
  return getNrpStorageStatus();
}

module.exports = {
  NrpConflictError,
  rowToRecord,
  recordValues,
  listRecords,
  listActiveRecords,
  listAllRecords,
  findActiveByDisplayNumber,
  createRecord,
  updateRecord,
  softDeleteRecord,
  restoreRecord,
  appendNewRecords,
  listPage,
  listCreators,
  listForExport,
  normalizeListParams,
  MAX_NRP_PAGE_SIZE,
  getStorageStatus
};

