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

const SPECIALIZATIONS = ['Мувер МСК', 'Инженер МСК', 'Курьер'];
const INDICATORS = [
  { value: 'critical', label: 'Совсем плохо', color: 'red' },
  { value: 'warning', label: 'Средне', color: 'light-red' },
  { value: 'tolerable', label: 'Терпимо', color: 'gray' }
];
const INDICATOR_VALUES = INDICATORS.map((item) => item.value);

let redListTablePromise = null;

function auditUser(req) {
  return req.authUser?.login || req.authUser?.username || '';
}

function denyRedListCity(req, city) {
  recordCityScopeDenied({ module: 'red-list', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: auditUser(req) });
  const error = new Error('Нет доступа к франшизе красного списка');
  error.status = 403;
  return error;
}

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
  return allowedCities(req)[0] || '76663cd1-710b-490f-aabc-997660fee3f7';
}

function normalizeRedListCity(value, fallback = '76663cd1-710b-490f-aabc-997660fee3f7') {
  return normalizeCityName(value) || fallback;
}

function redListCityMeta(req, query = {}) {
  const scope = cityScopeForQuery(req.authUser);
  const cityFilter = normalizeText(query.city || '');
  return buildCityMeta({ scope, cityFilter: cityFilter ? normalizeRedListCity(cityFilter) : '', allCitiesLabel: 'Все франшизы' });
}

function addCityScopeWhere(req, conditions, params, query = {}) {
  const requestedCity = normalizeText(query.city || '');
  if (requestedCity) {
    const city = normalizeRedListCity(requestedCity);
    if (!canAccessCity(req.authUser, city)) {
      throw denyRedListCity(req, city);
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

async function ensureRedListTable() {
  const pool = await getPool();
  if (!pool) throw new Error('DB not connected');

  if (!redListTablePromise) {
    redListTablePromise = pool.query(`CREATE TABLE IF NOT EXISTS red_list_performers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      fio VARCHAR(255) NOT NULL,
      reason TEXT NOT NULL,
      specialization VARCHAR(128) NOT NULL,
      indicator VARCHAR(32) NOT NULL,
      city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_red_list_indicator (indicator),
      INDEX idx_red_list_city_indicator (city, indicator),
      INDEX idx_red_list_specialization (specialization),
      INDEX idx_red_list_fio (fio)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`).catch((error) => {
      redListTablePromise = null;
      throw error;
    });
  }

  await redListTablePromise;
  const [cityColumns] = await pool.query("SHOW COLUMNS FROM red_list_performers LIKE 'city'");
  if (!cityColumns.length) {
    await pool.query("ALTER TABLE red_list_performers ADD COLUMN city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7' AFTER indicator");
  }
  return pool;
}

function mapRecord(row) {
  return {
    id: row.id,
    fio: row.fio,
    reason: row.reason,
    specialization: row.specialization,
    indicator: row.indicator,
    city: normalizeRedListCity(row.city),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function validatePayload(payload, partial = false, fallbackCity = '76663cd1-710b-490f-aabc-997660fee3f7') {
  const result = {};

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'fio')) {
    result.fio = normalizeText(payload.fio);
    if (!result.fio) return { error: 'ФИО обязательно' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'reason')) {
    result.reason = normalizeText(payload.reason);
    if (!result.reason) return { error: 'Причина обязательна' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'specialization')) {
    result.specialization = normalizeText(payload.specialization);
    if (!SPECIALIZATIONS.includes(result.specialization)) return { error: 'Некорректная специализация' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'indicator')) {
    result.indicator = normalizeText(payload.indicator);
    if (!INDICATOR_VALUES.includes(result.indicator)) return { error: 'Некорректная категория индикатора' };
  }

  if (!partial || Object.prototype.hasOwnProperty.call(payload, 'city')) {
    result.city = normalizeRedListCity(payload.city, fallbackCity);
  }

  return { value: result };
}


function buildRedListWhere(query = {}) {
  const q = normalizeText(query.q || '');
  const specialization = normalizeText(query.specialization || '');
  const indicator = normalizeText(query.indicator || '');
  const conditions = ['1=1'];
  const params = [];

  if (q) {
    conditions.push("CONCAT_WS(' ', fio, reason) LIKE ?");
    params.push(`%${q}%`);
  }
  if (specialization) {
    conditions.push('specialization = ?');
    params.push(specialization);
  }
  if (indicator) {
    conditions.push('indicator = ?');
    params.push(indicator);
  }

  return { conditions, params };
}

function redListWhere(req) {
  const { conditions, params } = buildRedListWhere(req.query);
  addCityScopeWhere(req, conditions, params, req.query);
  return { whereSql: conditions.join(' AND '), params };
}


async function getRedListById(pool, id) {
  const [rows] = await pool.query(
    'SELECT id, fio, reason, specialization, indicator, city, created_at, updated_at FROM red_list_performers WHERE id = ?',
    [id]
  );
  return rows[0] ? mapRecord(rows[0]) : null;
}

router.get('/meta', (req, res) => {
  res.json({ specializations: SPECIALIZATIONS, indicators: INDICATORS, cities: allowedCities(req), ...redListCityMeta(req, req.query) });
});

router.get('/', async (req, res) => {
  try {
    const pool = await ensureRedListTable();
    const { whereSql, params } = redListWhere(req);

    let sql = `SELECT id, fio, reason, specialization, indicator, city, created_at, updated_at
      FROM red_list_performers
      WHERE ${whereSql}`;

    sql += ` ORDER BY FIELD(indicator, 'critical', 'warning', 'tolerable'), updated_at DESC, fio ASC`;

    const [rows] = await pool.query(sql, params);
    res.json(rows.map(mapRecord));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


router.get('/export.csv', async (req, res) => {
  try {
    const pool = await ensureRedListTable();
    const { whereSql, params } = redListWhere(req);
    const [rows] = await pool.query(
      `SELECT id, fio, reason, specialization, indicator, city, created_at, updated_at
       FROM red_list_performers
       WHERE ${whereSql}
       ORDER BY created_at DESC, id DESC`,
      params
    );
    const cityMeta = redListCityMeta(req, req.query);
    await logAudit({ entityType: 'red_list', entityId: 'export.csv', action: 'export_csv', createdBy: auditUser(req), after: { filters: req.query, count: rows.length, ...cityMeta } });
    const csv = buildCsv(
      ['applied_city_scope', 'applied_city_filter', 'ФИО', 'Франшиза', 'Специализация', 'Причина', 'Категория'],
      rows.map((row) => [cityMeta.cityScopeLabel, cityMeta.cityFilter, row.fio, normalizeRedListCity(row.city), row.specialization, row.reason, row.indicator])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="red-list.csv"');
    res.send(csv);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const validation = validatePayload(req.body || {}, false, defaultCity(req));
    if (validation.error) return res.status(400).json({ error: validation.error });

    const { fio, reason, specialization, indicator, city } = validation.value;
    if (!canAccessCity(req.authUser, city)) {
      const error = denyRedListCity(req, city);
      return res.status(error.status).json({ error: error.message });
    }
    const pool = await ensureRedListTable();
    const [result] = await pool.query(
      'INSERT INTO red_list_performers (fio, reason, specialization, indicator, city) VALUES (?, ?, ?, ?, ?)',
      [fio, reason, specialization, indicator, city]
    );
    const [rows] = await pool.query(
      'SELECT id, fio, reason, specialization, indicator, city, created_at, updated_at FROM red_list_performers WHERE id = ?',
      [result.insertId]
    );

    const record = mapRecord(rows[0]);
    await logAudit({ entityType: 'red_list', entityId: record.id, action: 'create', createdBy: auditUser(req), after: record });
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

    const pool = await ensureRedListTable();
    const { fio, reason, specialization, indicator, city } = validation.value;
    if (!canAccessCity(req.authUser, city)) {
      const error = denyRedListCity(req, city);
      return res.status(error.status).json({ error: error.message });
    }
    const before = await getRedListById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyRedListCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query(
      'UPDATE red_list_performers SET fio = ?, reason = ?, specialization = ?, indicator = ?, city = ? WHERE id = ?',
      [fio, reason, specialization, indicator, city, id]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    const after = await getRedListById(pool, id);
    await logAudit({ entityType: 'red_list', entityId: id, action: 'update', createdBy: auditUser(req), before, after });
    res.json({ success: true, record: after });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.patch('/:id/indicator', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });

    const validation = validatePayload(req.body || {}, true, defaultCity(req));
    if (validation.error) return res.status(400).json({ error: validation.error });
    if (!validation.value.indicator) return res.status(400).json({ error: 'Категория индикатора обязательна' });

    const pool = await ensureRedListTable();
    const before = await getRedListById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyRedListCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query('UPDATE red_list_performers SET indicator = ? WHERE id = ?', [validation.value.indicator, id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    const after = await getRedListById(pool, id);
    await logAudit({ entityType: 'red_list', entityId: id, action: 'indicator_change', createdBy: auditUser(req), before, after });
    res.json({ success: true, record: after });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });
    const pool = await ensureRedListTable();
    const before = await getRedListById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    if (!canAccessCity(req.authUser, before.city)) {
      const error = denyRedListCity(req, before.city);
      return res.status(error.status).json({ error: error.message });
    }
    const [result] = await pool.query('DELETE FROM red_list_performers WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    await logAudit({ entityType: 'red_list', entityId: id, action: 'delete', createdBy: auditUser(req), before });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;

