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

const router = express.Router();

const STATUSES = [
  { value: 'issued', label: 'Выдано' },
  { value: 'not_returned', label: 'Не вернул' }
];
const STATUS_VALUES = STATUSES.map((item) => item.value);

let consumablesTablePromise = null;

function normalizeText(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function activeCities() {
  return listCities().filter((city) => city.isActive !== false).map((city) => city.name);
}

function allowedCities(req) {
  const scope = cityScopeForQuery(req.authUser);
  return scope.length ? scope : activeCities();
}

function defaultCity(req) {
  return allowedCities(req)[0] || 'Москва';
}

function normalizeConsumablesCity(value, fallback = 'Москва') {
  return normalizeCityName(value) || fallback;
}

function addCityScopeWhere(req, conditions, params, query = {}) {
  const requestedCity = normalizeText(query.city || '');
  if (requestedCity) {
    const city = normalizeConsumablesCity(requestedCity);
    if (!canAccessCity(req.authUser, city)) {
      throw denyConsumablesCity(req, city);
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

function normalizeQuantity(value) {
  const quantity = Number(String(value || '').replace(',', '.'));
  return Number.isFinite(quantity) ? Math.round(quantity * 100) / 100 : NaN;
}

function statusLabel(value) {
  return STATUSES.find((item) => item.value === value)?.label || value;
}

function consumablesCityMeta(req, query = {}) {
  const scope = cityScopeForQuery(req.authUser);
  const cityFilter = normalizeText(query.city || '');
  return buildCityMeta({ scope, cityFilter: cityFilter ? normalizeConsumablesCity(cityFilter) : '', allCitiesLabel: 'Все города' });
}

function auditUser(req) {
  return req.authUser?.login || req.authUser?.username || '';
}

function denyConsumablesCity(req, city) {
  recordCityScopeDenied({ module: 'consumables', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: auditUser(req) });
  const error = new Error('Нет доступа к городу расходников');
  error.status = 403;
  return error;
}

function formatDateTime(value) {
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    const hours = String(value.getHours()).padStart(2, '0');
    const minutes = String(value.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}`;
  }
  return String(value || '');
}

async function ensureConsumablesTable() {
  const pool = await getPool();
  if (!pool) throw new Error('DB not connected');

  if (!consumablesTablePromise) {
    consumablesTablePromise = pool.query(`CREATE TABLE IF NOT EXISTS consumables_records (
      id INT AUTO_INCREMENT PRIMARY KEY,
      fio VARCHAR(255) NOT NULL,
      item_name VARCHAR(255) NOT NULL,
      quantity DECIMAL(12,2) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'issued',
      city VARCHAR(128) NOT NULL DEFAULT 'Москва',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_consumables_status (status),
      INDEX idx_consumables_city_status (city, status),
      INDEX idx_consumables_fio (fio),
      INDEX idx_consumables_item_name (item_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`).catch((error) => {
      consumablesTablePromise = null;
      throw error;
    });
  }

  await consumablesTablePromise;
  const [cityColumns] = await pool.query("SHOW COLUMNS FROM consumables_records LIKE 'city'");
  if (!cityColumns.length) {
    await pool.query("ALTER TABLE consumables_records ADD COLUMN city VARCHAR(128) NOT NULL DEFAULT 'Москва' AFTER status");
  }
  return pool;
}

function mapRecord(row) {
  return {
    id: row.id,
    fio: row.fio,
    itemName: row.item_name,
    quantity: Number(row.quantity || 0),
    status: row.status,
    city: normalizeConsumablesCity(row.city),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function validatePayload(payload, partial = false, fallbackCity = 'Москва') {
  const result = {};

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'fio')) {
    result.fio = normalizeText(payload.fio);
    if (!result.fio) return { error: 'ФИО обязательно' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'itemName')) {
    result.itemName = normalizeText(payload.itemName);
    if (!result.itemName) return { error: 'Что выдано обязательно' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'quantity')) {
    result.quantity = normalizeQuantity(payload.quantity);
    if (!Number.isFinite(result.quantity) || result.quantity <= 0) return { error: 'Количество должно быть больше 0' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'status')) {
    result.status = normalizeText(payload.status || 'issued');
    if (!STATUS_VALUES.includes(result.status)) return { error: 'Некорректный статус' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'city')) {
    result.city = normalizeConsumablesCity(payload.city, fallbackCity);
  }

  return { value: result };
}

router.get('/meta', (req, res) => {
  res.json({ statuses: STATUSES, cities: allowedCities(req), ...consumablesCityMeta(req, req.query) });
});

function buildConsumablesWhere(query = {}) {
  const q = normalizeText(query.q || '');
  const status = normalizeText(query.status || '');
  const conditions = ['1=1'];
  const params = [];

  if (q) {
    conditions.push('CONCAT_WS(\' \', fio, item_name) LIKE ?');
    params.push(`%${q}%`);
  }
  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }

  return { conditions, params };
}

function consumablesWhere(req) {
  const { conditions, params } = buildConsumablesWhere(req.query);
  addCityScopeWhere(req, conditions, params, req.query);
  return { whereSql: conditions.join(' AND '), params };
}

async function getConsumableById(pool, id) {
  const [rows] = await pool.query(
    'SELECT id, fio, item_name, quantity, status, city, created_at, updated_at FROM consumables_records WHERE id = ?',
    [id]
  );
  return rows[0] ? mapRecord(rows[0]) : null;
}

router.get('/', async (req, res) => {
  try {
    const pool = await ensureConsumablesTable();
    const { whereSql, params } = consumablesWhere(req);

    let sql = `SELECT id, fio, item_name, quantity, status, city, created_at, updated_at
      FROM consumables_records
      WHERE ${whereSql}`;

    sql += ' ORDER BY created_at DESC, id DESC';
    const [rows] = await pool.query(sql, params);
    res.json(rows.map(mapRecord));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const validation = validatePayload(req.body || {}, false, defaultCity(req));
    if (validation.error) return res.status(400).json({ error: validation.error });

    const { fio, itemName, quantity, status, city } = validation.value;
    if (!canAccessCity(req.authUser, city)) {
      const error = denyConsumablesCity(req, city);
      return res.status(error.status).json({ error: error.message });
    }
    const pool = await ensureConsumablesTable();
    const [result] = await pool.query(
      'INSERT INTO consumables_records (fio, item_name, quantity, status, city) VALUES (?, ?, ?, ?, ?)',
      [fio, itemName, quantity, status, city]
    );
    const [rows] = await pool.query(
      'SELECT id, fio, item_name, quantity, status, city, created_at, updated_at FROM consumables_records WHERE id = ?',
      [result.insertId]
    );

    const record = mapRecord(rows[0]);
    await logAudit({ entityType: 'consumable', entityId: record.id, action: 'create', createdBy: auditUser(req), after: record });
    res.json({ success: true, record });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });

    const validation = validatePayload(req.body || {}, false, defaultCity(req));
    if (validation.error) return res.status(400).json({ error: validation.error });

    const pool = await ensureConsumablesTable();
    const { fio, itemName, quantity, status, city } = validation.value;
    if (!canAccessCity(req.authUser, city)) {
      const error = denyConsumablesCity(req, city);
      return res.status(error.status).json({ error: error.message });
    }
    const before = await getConsumableById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись о расходнике не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyConsumablesCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query(
      'UPDATE consumables_records SET fio = ?, item_name = ?, quantity = ?, status = ?, city = ? WHERE id = ?',
      [fio, itemName, quantity, status, city, id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись о расходнике не найдена' });
    const after = await getConsumableById(pool, id);
    await logAudit({ entityType: 'consumable', entityId: id, action: 'update', createdBy: auditUser(req), before, after });
    res.json({ success: true, record: after });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.patch('/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });

    const validation = validatePayload(req.body || {}, true, defaultCity(req));
    if (validation.error) return res.status(400).json({ error: validation.error });
    if (!validation.value.status) return res.status(400).json({ error: 'Статус обязателен' });

    const pool = await ensureConsumablesTable();
    const before = await getConsumableById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись о расходнике не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyConsumablesCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query('UPDATE consumables_records SET status = ? WHERE id = ?', [validation.value.status, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись о расходнике не найдена' });
    const after = await getConsumableById(pool, id);
    await logAudit({ entityType: 'consumable', entityId: id, action: 'status_change', createdBy: auditUser(req), before, after });
    res.json({ success: true, record: after });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });
    const pool = await ensureConsumablesTable();
    const before = await getConsumableById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись о расходнике не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyConsumablesCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query('DELETE FROM consumables_records WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись о расходнике не найдена' });
    await logAudit({ entityType: 'consumable', entityId: id, action: 'delete', createdBy: auditUser(req), before });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/export.csv', async (req, res) => {
  try {
    const pool = await ensureConsumablesTable();
    const { whereSql, params } = consumablesWhere(req);
    const [rows] = await pool.query(
      `SELECT id, fio, item_name, quantity, status, city, created_at, updated_at
       FROM consumables_records
       WHERE ${whereSql}
       ORDER BY created_at DESC, id DESC`,
      params
    );

    const cityMeta = consumablesCityMeta(req, req.query);
    await logAudit({ entityType: 'consumable', entityId: 'export.csv', action: 'export_csv', createdBy: auditUser(req), after: { filters: req.query, count: rows.length, ...cityMeta } });

    const csv = buildCsv(
      ['applied_city_scope', 'applied_city_filter', 'ФИО', 'Город', 'Количество', 'Что выдано', 'Статус', 'Дата выдачи'],
      rows.map((row) => [
        cityMeta.cityScopeLabel,
        cityMeta.cityFilter,
        row.fio,
        normalizeConsumablesCity(row.city),
        Number(row.quantity || 0).toString().replace('.', ','),
        row.item_name,
        statusLabel(row.status),
        formatDateTime(row.created_at)
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="consumables.csv"');
    res.send(csv);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;
