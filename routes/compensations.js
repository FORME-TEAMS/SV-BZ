const express = require('express');
const { getPool } = require('../services/db');
const { buildCsv } = require('../services/csvService');
const { logAudit } = require('../services/auditService');
const authService = require('../services/authService');
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const canAccessCity = authService.canAccessCity || (() => true);
const { listCities, normalizeCityName } = require('../services/cityDirectory');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');
const { recordCityScopeDenied } = require('../services/observability');
const { findVendor } = require('../services/vendorMap');
const { readCompensationSettingsAsync: readCompensationSettings } = require('../services/compensationSettings');

const router = express.Router();

const REASONS = ['NRP', 'Почасовая оплата', 'Чеки', 'Стажировка', 'Аренда', 'Переклейка', 'Модульный ремонт', 'Обновление ПО', 'QR', 'Добавление ПБ', 'Воблер'];
const ENTRY_TYPES = { compensation: 'Компенсация', adjustment: 'Корректировка' };
const SPECIALIZATIONS = ['Мувер МСК', 'Инженер МСК', 'Инженер IOT', 'Супервайзер МСК', 'Курьер'];

let compensationsTablePromise = null;

function auditUser(req) {
  return req.authUser?.login || req.authUser?.username || '';
}

function denyCompensationCity(req, city) {
  recordCityScopeDenied({ module: 'compensations', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: auditUser(req) });
  const error = new Error('Нет доступа к франшизе компенсаций');
  error.status = 403;
  return error;
}

function normalizeDate(value) {
  const raw = (value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  return raw;
}

function normalizeDateRange(query) {
  const from = normalizeDate(query.from) || normalizeDate(query.date);
  const to = normalizeDate(query.to) || from;
  if (!from || !to) return { error: 'Дата обязательна' };
  if (from > to) return { error: 'Дата начала не может быть позже даты окончания' };
  return { from, to };
}

function formatDbDate(value) {
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value || '').slice(0, 10);
}

function normalizeName(value) {
  return (value || '').trim().replace(/\s+/g, ' ');
}

function activeCities() {
  return listCities().filter((city) => city.isActive !== false).map((city) => city.name);
}

function allowedCities(req) {
  const scope = cityScopeForQuery(req.authUser);
  return scope.length ? scope : activeCities();
}

function defaultCity(req) {
  return allowedCities(req)[0] || '76663cd1-710b-490f-aabc-997660fee3f7';
}

function compensationCityMeta(req, query = {}) {
  const scope = cityScopeForQuery(req.authUser);
  const cityFilter = normalizeName(query.city || '') ? normalizeCompensationCity(query.city) : '';
  return buildCityMeta({ scope, cityFilter, allCitiesLabel: 'Все франшизы' });
}

function normalizeCompensationCity(value, fallback = '76663cd1-710b-490f-aabc-997660fee3f7') {
  return normalizeCityName(value) || fallback;
}

function addCityScopeWhere(req, conditions, params, query = {}) {
  const requestedCity = normalizeName(query.city || '');
  if (requestedCity) {
    const city = normalizeCompensationCity(requestedCity);
    if (!canAccessCity(req.authUser, city)) {
      throw denyCompensationCity(req, city);
    }
    conditions.push('city = ?');
    params.push(city);
    return;
  }
  const scope = cityScopeForQuery(req.authUser);
  if (scope.length) {
    conditions.push(`city IN (${scope.map(() => '?').join(', ')})`);
    params.push(...scope);
  }
}


function normalizeEntryType(value) {
  const raw = String(value || '').trim().toLowerCase();
  return raw === 'adjustment' || raw === 'корректировка' ? 'adjustment' : 'compensation';
}

function entryTypeLabel(value) {
  return ENTRY_TYPES[normalizeEntryType(value)] || ENTRY_TYPES.compensation;
}

function compensationSettings(req) {
  return readCompensationSettings(req.app.locals.polygonStatsDataDir);
}

function uniqueReasons(...groups) {
  const seen = new Set();
  const result = [];
  for (const group of groups) {
    for (const reason of Array.isArray(group) ? group : []) {
      const text = String(reason || '').trim();
      const key = text.toLowerCase();
      if (!text || seen.has(key)) continue;
      seen.add(key);
      result.push(text);
    }
  }
  return result;
}

async function reasonOptionsForRequest(req) {
  const settings = await compensationSettings(req);
  const adjustmentReasons = settings.adjustmentReasons || [];
  return {
    compensationReasons: REASONS,
    adjustmentReasons,
    allReasons: uniqueReasons(REASONS, adjustmentReasons),
  };
}

function normalizeMoney(value) {
  const num = Number(String(value || '').replace(',', '.'));
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : NaN;
}

async function ensureCompensationsTable() {
  const pool = await getPool();
  if (!pool) throw new Error('DB not connected');

  if (!compensationsTablePromise) {
    compensationsTablePromise = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS compensations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        compensation_date DATE NOT NULL,
        fio VARCHAR(255) NOT NULL,
        reason VARCHAR(128) NOT NULL,
        specialization VARCHAR(128) NOT NULL,
        amount DECIMAL(12,2) NOT NULL,
        entry_type VARCHAR(32) NOT NULL DEFAULT 'compensation',
        city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7',
        created_by VARCHAR(128) NOT NULL DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_compensations_date (compensation_date),
        INDEX idx_compensations_city_date (city, compensation_date),
        INDEX idx_compensations_fio (fio),
        INDEX idx_compensations_date_fio_reason (compensation_date, fio, reason)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

      const [indexesRaw] = await pool.query(
        'SHOW INDEX FROM compensations WHERE Key_name = ?',
        ['idx_compensations_date_fio_reason']
      );
      const indexes = Array.isArray(indexesRaw) ? indexesRaw : [];
      if (!indexes.length) {
        await pool.query('CREATE INDEX idx_compensations_date_fio_reason ON compensations (compensation_date, fio, reason)');
      }
      const [cityColumns] = await pool.query("SHOW COLUMNS FROM compensations LIKE 'city'");
      if (!cityColumns.length) {
        await pool.query("ALTER TABLE compensations ADD COLUMN city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7' AFTER amount");
      }
      const [typeColumns] = await pool.query("SHOW COLUMNS FROM compensations LIKE 'entry_type'");
      if (!typeColumns.length) {
        await pool.query("ALTER TABLE compensations ADD COLUMN entry_type VARCHAR(32) NOT NULL DEFAULT 'compensation' AFTER amount");
      }
      // created_by is expected to exist in modern schema; skip runtime migration check
    })().catch((error) => {
      compensationsTablePromise = null;
      throw error;
    });
  }

  await compensationsTablePromise;
  return pool;
}

async function getCompensationById(pool, id) {
  const [rows] = await pool.query(
    `SELECT id, compensation_date, fio, reason, specialization, amount, entry_type, city, created_at, updated_at
     FROM compensations
     WHERE id = ?`,
    [id]
  );
  return rows[0] ? mapRecord(rows[0]) : null;
}

function mapRecord(row) {
  return {
    id: row.id,
    date: formatDbDate(row.compensation_date),
    fio: row.fio,
    reason: row.reason,
    specialization: row.specialization,
    amount: Number(row.amount || 0),
    entryType: normalizeEntryType(row.entry_type),
    entryTypeLabel: entryTypeLabel(row.entry_type),
    city: normalizeCompensationCity(row.city),
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}


function buildEmployeeCategorySummary(records, reasonOptions = REASONS) {
  const employeesMap = new Map();

  for (const record of records) {
    const employeeKey = `${record.city}|||${record.fio}|||${record.specialization}`;
    if (!employeesMap.has(employeeKey)) {
      employeesMap.set(employeeKey, {
        fio: record.fio,
        city: record.city,
        specialization: record.specialization,
        categories: Object.fromEntries(reasonOptions.map(reason => [reason, 0])),
        entryTypes: new Set(),
        totalAmount: 0,
        count: 0
      });
    }

    const employee = employeesMap.get(employeeKey);
    employee.entryTypes.add(entryTypeLabel(record.entryType));
    if (Object.prototype.hasOwnProperty.call(employee.categories, record.reason)) {
      employee.categories[record.reason] += record.amount;
    }
    employee.totalAmount += record.amount;
    employee.count += 1;
  }

  return Array.from(employeesMap.values()).map((employee) => ({ ...employee, entryTypes: Array.from(employee.entryTypes).join(', ') || ENTRY_TYPES.compensation })).sort((a, b) => b.totalAmount - a.totalAmount || a.fio.localeCompare(b.fio));
}

function formatCsvMoney(value) {
  return Number(value || 0).toFixed(2).replace('.', ',');
}

function buildCompensationsCsv(employees, cityMeta = {}, reasonOptions = REASONS) {
  const headers = ['applied_city_scope', 'applied_city_filter', 'ФИО', 'Вендинг пользователя', 'Франшиза', 'Роль', 'Тип', ...reasonOptions, 'Итого'];
  const totals = Object.fromEntries(reasonOptions.map(reason => [reason, 0]));
  let grandTotal = 0;
  const rows = [];

  for (const employee of employees) {
    for (const reason of reasonOptions) {
      totals[reason] += employee.categories[reason] || 0;
    }
    grandTotal += employee.totalAmount;
    rows.push([
      cityMeta.cityScopeLabel || 'Все франшизы',
      cityMeta.cityFilter || '',
      employee.fio,
      findVendor(employee.fio) || '',
      employee.city || '76663cd1-710b-490f-aabc-997660fee3f7',
      employee.specialization,
      employee.entryTypes || ENTRY_TYPES.compensation,
      ...reasonOptions.map(reason => formatCsvMoney(employee.categories[reason] || 0)),
      formatCsvMoney(employee.totalAmount)
    ]);
  }

  rows.push([
    cityMeta.cityScopeLabel || 'Все франшизы',
    cityMeta.cityFilter || '',
    'Итого',
    '',
    '',
    '',
    '',
    ...reasonOptions.map(reason => formatCsvMoney(totals[reason] || 0)),
    formatCsvMoney(grandTotal)
  ]);

  return buildCsv(headers, rows);
}


router.get('/meta', async (req, res) => {
  const cityMeta = compensationCityMeta(req, req.query);
  const { adjustmentReasons, allReasons } = await reasonOptionsForRequest(req);
  res.json({ reasons: REASONS, adjustmentReasons, reasonOptions: allReasons, entryTypes: ENTRY_TYPES, specializations: SPECIALIZATIONS, cities: allowedCities(req), ...cityMeta });
});

router.get('/people', async (req, res) => {
  try {
    const search = normalizeName(req.query.q || '');
    if (search.length < 2) return res.json([]);

    const pool = await ensureCompensationsTable();
    const query = `%${search}%`;
    const conditions = ['fio LIKE ?'];
    const params = [query];
    addCityScopeWhere(req, conditions, params, req.query);
    const [rows] = await pool.query(
      `SELECT fio, specialization, city, SUM(amount) AS total_amount, MAX(compensation_date) AS last_date
       FROM compensations
       WHERE ${conditions.join(' AND ')}
       GROUP BY fio, specialization, city
       ORDER BY last_date DESC, fio ASC
       LIMIT 20`,
      params
    );
    res.json(rows.map(row => ({
      fio: row.fio,
      specialization: row.specialization,
      city: normalizeCompensationCity(row.city),
      totalAmount: Number(row.total_amount || 0),
      lastDate: formatDbDate(row.last_date)
    })));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/stats', async (req, res) => {
  try {
    const range = normalizeDateRange(req.query);
    if (range.error) return res.status(400).json({ error: range.error });
    const { from, to } = range;

    const pool = await ensureCompensationsTable();
    const conditions = ['compensation_date BETWEEN ? AND ?'];
    const params = [from, to];
    addCityScopeWhere(req, conditions, params, req.query);
    const [rows] = await pool.query(
      `SELECT c.id, c.compensation_date, c.fio, c.reason, c.specialization, c.amount, c.entry_type, c.city,
              c.created_at, c.updated_at,
              COALESCE(NULLIF(c.created_by, ''), (
                SELECT al.created_by
                FROM audit_logs al
                WHERE al.entity_type = 'compensation' AND al.entity_id = CAST(c.id AS CHAR) AND al.action = 'create'
                ORDER BY al.created_at DESC, al.id DESC LIMIT 1
              ), '') AS created_by
       FROM compensations c
       WHERE ${conditions.join(' AND ')}
       ORDER BY compensation_date DESC, created_at DESC, id DESC`,
      params
    );

    const records = rows.map(mapRecord);
    const { allReasons } = await reasonOptionsForRequest(req);
    const daysMap = new Map();
    const reasonMap = new Map();

    for (const record of records) {
      if (!daysMap.has(record.date)) {
        daysMap.set(record.date, { date: record.date, totalAmount: 0, count: 0, records: [] });
      }
      const day = daysMap.get(record.date);
      day.totalAmount += record.amount;
      day.count += 1;
      day.records.push(record);
      if (!reasonMap.has(record.reason)) {
        reasonMap.set(record.reason, { reason: record.reason, totalAmount: 0, count: 0 });
      }
      const reason = reasonMap.get(record.reason);
      reason.totalAmount += record.amount;
      reason.count += 1;
    }

    const days = Array.from(daysMap.values()).sort((a, b) => b.date.localeCompare(a.date));
    const employees = buildEmployeeCategorySummary(records, allReasons);
    const reasons = Array.from(reasonMap.values()).sort((a, b) => b.totalAmount - a.totalAmount || a.reason.localeCompare(b.reason));

    const cityMeta = compensationCityMeta(req, req.query);
    res.json({
      success: true,
      range: { from, to },
      ...cityMeta,
      stats: {
        totalAmount: records.reduce((sum, item) => sum + item.amount, 0),
        totalRecords: records.length,
        totalEmployees: employees.length,
        totalDays: days.length
      },
      days,
      employees,
      reasons,
      reasonOptions: allReasons
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


router.get('/download', async (req, res) => {
  try {
    const range = normalizeDateRange(req.query);
    if (range.error) return res.status(400).json({ error: range.error });
    const { from, to } = range;

    const pool = await ensureCompensationsTable();
    const conditions = ['compensation_date BETWEEN ? AND ?'];
    const params = [from, to];
    addCityScopeWhere(req, conditions, params, req.query);
    const [rows] = await pool.query(
      `SELECT id, compensation_date, fio, reason, specialization, amount, entry_type, city, created_at, updated_at
       FROM compensations
       WHERE ${conditions.join(' AND ')}
       ORDER BY fio ASC, specialization ASC, reason ASC`,
      params
    );

    const records = rows.map(mapRecord);
    const { allReasons } = await reasonOptionsForRequest(req);
    const employees = buildEmployeeCategorySummary(records, allReasons);
    const cityMeta = compensationCityMeta(req, req.query);
    await logAudit({ entityType: 'compensation', entityId: 'download', action: 'export_csv', createdBy: auditUser(req), after: { from, to, records: records.length, employees: employees.length, ...cityMeta } });
    const csv = buildCompensationsCsv(employees, cityMeta, allReasons);
    const suffix = from === to ? from : `${from}_${to}`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="compensations_${suffix}.csv"`);
    res.send(csv);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const date = normalizeDate(payload.date);
    const fio = normalizeName(payload.fio);
    const reason = (payload.reason || '').trim();
    const specialization = (payload.specialization || '').trim();
    const amount = normalizeMoney(payload.amount);
    const entryType = normalizeEntryType(payload.entryType || payload.type);
    const city = normalizeCompensationCity(payload.city, defaultCity(req));

    if (!date || !fio || !reason || !specialization || !Number.isFinite(amount) || amount === 0) {
      return res.status(400).json({ error: 'Дата, ФИО, сумма, причина и специализация обязательны' });
    }
    const { compensationReasons, adjustmentReasons } = await reasonOptionsForRequest(req);
    const allowedReasons = entryType === 'adjustment' ? adjustmentReasons : compensationReasons;
    if (!allowedReasons.includes(reason)) {
      return res.status(400).json({ error: entryType === 'adjustment' ? 'Некорректная причина корректировки' : 'Некорректная причина компенсации' });
    }
    if (!SPECIALIZATIONS.includes(specialization)) return res.status(400).json({ error: 'Некорректная специализация' });

    if (!canAccessCity(req.authUser, city)) {
      const error = denyCompensationCity(req, city);
      return res.status(error.status).json({ error: error.message });
    }

    const pool = await ensureCompensationsTable();
    const [result] = await pool.query(
      'INSERT INTO compensations (compensation_date, fio, reason, specialization, amount, entry_type, city, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [date, fio, reason, specialization, amount, entryType, city, auditUser(req)]
    );

    const [rows] = await pool.query(
      'SELECT id, compensation_date, fio, reason, specialization, amount, entry_type, city, created_at, updated_at FROM compensations WHERE id = ?',
      [result.insertId]
    );
    const record = mapRecord(rows[0]);
    await logAudit({ entityType: 'compensation', entityId: record.id, action: 'create', createdBy: auditUser(req), after: record });

    res.json({ success: true, record });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });
    const pool = await ensureCompensationsTable();
    const before = await getCompensationById(pool, id);
    if (!before) return res.status(404).json({ error: 'Компенсация не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyCompensationCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query('DELETE FROM compensations WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Компенсация не найдена' });
    await logAudit({ entityType: 'compensation', entityId: id, action: 'delete', createdBy: auditUser(req), before });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;

