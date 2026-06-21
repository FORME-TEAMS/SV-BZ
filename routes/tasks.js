const express = require('express');
const { getPool } = require('../services/db');
const fs = require('fs');
const path = require('path');
const { parseCsvFileCached, buildCsv, csvTemplate } = require('../services/csvService');
const { logAudit } = require('../services/auditService');
const { pickLatestVendingsFile } = require('../services/vendingsFileService');
const { canAccessCity, cityScopeForQuery } = require('../services/authService');
const { listCities, resolveCity } = require('../services/cityDirectory');
const { resolveCityDataDir } = require('../services/polygonCityService');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');
const { recordCityScopeDenied } = require('../services/observability');

const router = express.Router();

const TASK_STATUSES = ['Новая', 'В работе', 'Ожидание', 'Завершена'];
const TASK_STATUS_SET = new Set(TASK_STATUSES);

function normalizeTaskStatus(status) {
  return String(status || '').trim();
}

function allowedTaskCities(user = null) {
  const scope = cityScopeForQuery(user);
  const cities = scope.length ? scope : listCities().filter((city) => city.isActive !== false).map((city) => city.name);
  return cities.filter((city) => canAccessCity(user, city));
}

function requestedTaskCity(req, rawCity = req.query?.city || req.body?.city || '') {
  const fallback = cityScopeForQuery(req.authUser)[0] || allowedTaskCities(req.authUser)[0] || 'Москва';
  const city = resolveCity(rawCity || fallback);
  if (!canAccessCity(req.authUser, city)) {
    recordCityScopeDenied({ module: 'tasks', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: req.authUser?.login || req.authUser?.username || '' });
    const error = new Error('Нет доступа к выбранному городу');
    error.status = 403;
    throw error;
  }
  return city;
}

function cityScopeCondition(req, alias = 't') {
  const cities = allowedTaskCities(req.authUser);
  if (!cities.length) return { sql: '1=0', params: [] };
  return { sql: `${alias}.city IN (${cities.map(() => '?').join(',')})`, params: cities };
}

function taskCityMeta(req, query = {}) {
  const scope = cityScopeForQuery(req.authUser);
  const cityFilter = String(query.city || '').trim();
  return buildCityMeta({ scope, cityFilter: cityFilter ? resolveCity(cityFilter) : '', allCities: allowedTaskCities(req.authUser), allCitiesLabel: 'Все города' });
}

function handleTaskError(res, error) {
  return res.status(error.status || 500).json({ error: error.message });
}

function validateTaskPayload(payload = {}, { requireId = false, taskId = 0, city = '' } = {}) {
  const displayNumber = String(payload.displayNumber || '').trim();
  const placeName = String(payload.placeName || '').trim();
  const address = String(payload.address || '').trim();
  const status = normalizeTaskStatus(payload.status);
  const categoryId = Number(payload.categoryId);
  const resolvedCity = resolveCity(city || payload.city || 'Москва');
  const errors = [];
  if (requireId && (!Number.isInteger(taskId) || taskId <= 0)) errors.push('id обязателен');
  if (!displayNumber) errors.push('displayNumber обязателен');
  if (!placeName) errors.push('placeName обязателен');
  if (!status) errors.push('status обязателен');
  if (status && !TASK_STATUS_SET.has(status)) errors.push(`status должен быть одним из: ${TASK_STATUSES.join(', ')}`);
  if (!Number.isInteger(categoryId) || categoryId <= 0) errors.push('categoryId обязателен');
  return { valid: !errors.length, errors, value: { displayNumber, placeName, address, status, categoryId, city: resolvedCity } };
}

function auditUser(req) {
  return req.authUser?.login || req.authUser?.username || '';
}

async function ensureTasksTables() {
  const pool = await getPool();
  if (!pool) throw new Error('DB not connected');

  await pool.query(`CREATE TABLE IF NOT EXISTS task_categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(191) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

  await pool.query(`CREATE TABLE IF NOT EXISTS tasks (
    id INT AUTO_INCREMENT PRIMARY KEY,
    display_number VARCHAR(128) NOT NULL,
    place_name TEXT NOT NULL,
    address TEXT,
    status VARCHAR(128) NOT NULL,
    category_id INT NOT NULL,
    city VARCHAR(128) NOT NULL DEFAULT 'Москва',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_task_category FOREIGN KEY (category_id) REFERENCES task_categories(id)
      ON DELETE RESTRICT ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

  const [cityColumns] = await pool.query("SHOW COLUMNS FROM tasks LIKE 'city'");
  if (!Array.isArray(cityColumns) || cityColumns.length === 0) {
    await pool.query("ALTER TABLE tasks ADD COLUMN city VARCHAR(128) NOT NULL DEFAULT 'Москва'");
  }
  const [cityIndexes] = await pool.query("SHOW INDEX FROM tasks WHERE Key_name = 'idx_tasks_city'");
  if (!Array.isArray(cityIndexes) || cityIndexes.length === 0) {
    await pool.query('CREATE INDEX idx_tasks_city ON tasks (city)');
  }

  return pool;
}

router.get('/statuses', (_req, res) => {
  res.json({ statuses: TASK_STATUSES });
});

router.get('/meta', (req, res) => {
  res.json({ cities: allowedTaskCities(req.authUser), ...taskCityMeta(req, req.query) });
});

router.get('/categories', async (req, res) => {
  try {
    const pool = await ensureTasksTables();
    const [rows] = await pool.query('SELECT id, name FROM task_categories ORDER BY name ASC');
    res.json(rows);
  } catch (error) {
    handleTaskError(res, error);
  }
});

router.post('/categories', async (req, res) => {
  try {
    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Название категории обязательно' });

    const pool = await ensureTasksTables();
    await pool.query('INSERT INTO task_categories (name) VALUES (?)', [name]);
    res.json({ success: true });
  } catch (error) {
    if ((error.message || '').includes('Duplicate')) {
      return res.status(409).json({ error: 'Категория уже существует' });
    }
    res.status(500).json({ error: error.message });
  }
});

router.get('/', async (req, res) => {
  try {
    const city = req.query?.city ? requestedTaskCity(req) : '';
    const pool = await ensureTasksTables();
    const q = String(req.query?.q || '').trim();
    const wildcard = `%${q}%`;
    const cityScope = city ? [city] : allowedTaskCities(req.authUser);
    const baseSql = `SELECT t.id, t.display_number, t.place_name, t.address, t.status, t.category_id, t.city, c.name AS category_name,
      t.created_at, t.updated_at
      FROM tasks t
      INNER JOIN task_categories c ON c.id = t.category_id`;
    const where = [];
    const params = [];
    if (q) { where.push('(t.display_number LIKE ? OR t.place_name LIKE ? OR t.address LIKE ? OR t.status LIKE ? OR c.name LIKE ?)'); params.push(wildcard, wildcard, wildcard, wildcard, wildcard); }
    if (cityScope.length) { where.push(`t.city IN (${cityScope.map(() => '?').join(',')})`); params.push(...cityScope); }
    const sql = `${baseSql}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY t.created_at DESC`;
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (error) {
    handleTaskError(res, error);
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const city = requestedTaskCity(req, payload.city);
    const check = validateTaskPayload(payload, { city });
    if (!check.valid) return res.status(400).json({ error: check.errors.join('; '), code: 'TASK_VALIDATION_ERROR', errors: check.errors });
    const { displayNumber, placeName, address, status, categoryId } = check.value;

    const pool = await ensureTasksTables();
    const [result] = await pool.query(
      'INSERT INTO tasks (display_number, place_name, address, status, category_id, city) VALUES (?, ?, ?, ?, ?, ?)',
      [displayNumber, placeName, address, status, categoryId, city]
    );
    const taskId = result?.insertId || '';
    await logAudit({ entityType: 'task', entityId: taskId, action: 'create', createdBy: auditUser(req), after: { id: taskId, displayNumber, placeName, address, status, categoryId, city } });

    res.json({ success: true, id: taskId });
  } catch (error) {
    handleTaskError(res, error);
  }
});

router.put('/:id', async (req, res) => {
  try {
    const taskId = Number(req.params.id);
    const payload = req.body || {};
    const city = requestedTaskCity(req, payload.city);
    const check = validateTaskPayload(payload, { requireId: true, taskId, city });
    if (!check.valid) return res.status(400).json({ error: check.errors.join('; '), code: 'TASK_VALIDATION_ERROR', errors: check.errors });
    const { displayNumber, placeName, address, status, categoryId } = check.value;

    const pool = await ensureTasksTables();
    const scope = cityScopeCondition(req);
    const [result] = await pool.query(
      `UPDATE tasks SET display_number = ?, place_name = ?, address = ?, status = ?, category_id = ?, city = ? WHERE id = ? AND ${scope.sql}`,
      [displayNumber, placeName, address, status, categoryId, city, taskId, ...scope.params]
    );
    if (Number(result?.affectedRows || 0) === 0) return res.status(404).json({ error: 'Задача не найдена или недоступна' });
    await logAudit({ entityType: 'task', entityId: taskId, action: 'update', createdBy: auditUser(req), after: { id: taskId, displayNumber, placeName, address, status, categoryId, city } });
    res.json({ success: true });
  } catch (error) {
    handleTaskError(res, error);
  }
});


router.delete('/bulk', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids)
      ? [...new Set(req.body.ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
      : [];
    if (!ids.length) return res.status(400).json({ error: 'ids обязателен', code: 'TASK_BULK_DELETE_VALIDATION_ERROR' });
    if (ids.length > 500) return res.status(400).json({ error: 'Нельзя удалить больше 500 задач за раз', code: 'TASK_BULK_DELETE_LIMIT' });

    const pool = await ensureTasksTables();
    const placeholders = ids.map(() => '?').join(',');
    const scope = cityScopeCondition(req);
    const [result] = await pool.query(`DELETE FROM tasks WHERE id IN (${placeholders}) AND ${scope.sql}`, [...ids, ...scope.params]);
    const deleted = Number(result?.affectedRows || 0);
    await logAudit({ entityType: 'task', entityId: 'bulk', action: 'bulk_delete', createdBy: auditUser(req), after: { ids, requested: ids.length, deleted } });
    res.json({ success: true, requested: ids.length, deleted });
  } catch (error) {
    handleTaskError(res, error);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const taskId = Number(req.params.id);
    if (!taskId) return res.status(400).json({ error: 'id обязателен' });
    const pool = await ensureTasksTables();
    const scope = cityScopeCondition(req);
    const [result] = await pool.query(`DELETE FROM tasks WHERE id = ? AND ${scope.sql}`, [taskId, ...scope.params]);
    if (Number(result?.affectedRows || 0) === 0) return res.status(404).json({ error: 'Задача не найдена или недоступна' });
    await logAudit({ entityType: 'task', entityId: taskId, action: 'delete', createdBy: auditUser(req), after: { id: taskId } });
    res.json({ success: true });
  } catch (error) {
    handleTaskError(res, error);
  }
});

function buildCoordsMap(csvPath) {
  const parsed = parseCsvFileCached(csvPath, { headers: false });
  const map = new Map();
  for (const row of parsed.rows) {
    const cols = row.values;
    const machine = cols[2];
    const lat = cols[20];
    const lon = cols[21];
    if (machine) map.set(String(machine).trim(), { lat, lon });
  }
  return map;
}


function buildVendingStatusMap(csvPath) {
  const parsed = parseCsvFileCached(csvPath, { headers: false });
  const statusMap = new Map();
  for (const row of parsed.rows) {
    const cols = row.values;
    const machine = (cols[2] || '').toString().trim();
    const status = (cols[8] || '').toString().trim().toLowerCase();
    if (!machine) continue;
    statusMap.set(machine, status);
  }
  return statusMap;
}

router.post('/sync/by-category', async (req, res) => {
  try {
    const categoryId = Number(req.body?.categoryId || 0);
    if (!categoryId) return res.status(400).json({ error: 'categoryId обязателен' });

    const city = requestedTaskCity(req);
    const pool = await ensureTasksTables();
    const [taskRows] = await pool.query(
      'SELECT id, display_number, status FROM tasks WHERE category_id = ? AND city = ?',
      [categoryId, city]
    );

    const vendingsFile = pickLatestVendingsFile(resolveCityDataDir(path.join(process.cwd(), 'data'), city));
    const vendingStatuses = vendingsFile && fs.existsSync(vendingsFile.fullPath) ? buildVendingStatusMap(vendingsFile.fullPath) : new Map();
    const idsToComplete = [];

    for (const task of taskRows) {
      const machine = String(task.display_number || '').trim();
      if (!machine) continue;
      const vendingStatus = vendingStatuses.get(machine);
      if (vendingStatus === 'ok') idsToComplete.push(task.id);
    }

    if (idsToComplete.length) {
      const placeholders = idsToComplete.map(() => '?').join(',');
      await pool.query(`UPDATE tasks SET status = 'Завершена' WHERE id IN (${placeholders})`, idsToComplete);
    }
    await logAudit({ entityType: 'task_category', entityId: categoryId, action: 'sync_by_category', createdBy: auditUser(req), after: { categoryId, city, checked: taskRows.length, completed: idsToComplete.length } });

    return res.json({
      success: true,
      categoryId,
      city,
      checked: taskRows.length,
      completed: idsToComplete.length
    });
  } catch (error) {
    return handleTaskError(res, error);
  }
});


router.get('/template.csv', (req, res) => {
  const city = allowedTaskCities(req.authUser)[0] || 'Москва';
  const csv = csvTemplate(
    ['display_number', 'place_name', 'address', 'status', 'category', 'city'],
    [{ display_number: '12345', place_name: 'Название точки', address: `${city}, улица 1`, status: 'Новая', category: 'Сервис', city }]
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tasks_template.csv"');
  res.send(csv);
});

router.get('/export/filtered.csv', async (req, res) => {
  try {
    const city = req.query?.city ? requestedTaskCity(req) : '';
    const pool = await ensureTasksTables();
    const q = (req.query.q || '').toString().trim();
    const status = (req.query.status || '').toString().trim();
    const categoryId = Number(req.query.categoryId || 0);
    const cityScope = city ? [city] : allowedTaskCities(req.authUser);
    let sql = `SELECT t.display_number, t.place_name, t.address, t.status, t.category_id, t.city
      FROM tasks t
      WHERE 1=1`;
    const params = [];
    if (q) {
      sql += ` AND CONCAT_WS(' ', t.display_number, t.place_name, t.address) LIKE ?`;
      params.push(`%${q}%`);
    }
    if (status) {
      sql += ` AND t.status = ?`;
      params.push(status);
    }
    if (categoryId) {
      sql += ` AND t.category_id = ?`;
      params.push(categoryId);
    }
    if (cityScope.length) {
      sql += ` AND t.city IN (${cityScope.map(() => '?').join(',')})`;
      params.push(...cityScope);
    }
    const [rows] = await pool.query(sql, params);
    const cityMeta = taskCityMeta(req, req.query);
    await logAudit({ entityType: 'task', entityId: 'export.filtered.csv', action: 'export_filtered_csv', createdBy: auditUser(req), after: { filters: req.query, count: rows.length, ...cityMeta } });

    const coordsByCity = new Map();
    for (const taskCity of [...new Set(rows.map((task) => task.city || 'Москва'))]) {
      const vendingsFile = pickLatestVendingsFile(resolveCityDataDir(path.join(process.cwd(), 'data'), taskCity));
      coordsByCity.set(taskCity, vendingsFile && fs.existsSync(vendingsFile.fullPath) ? buildCoordsMap(vendingsFile.fullPath) : new Map());
    }
    if (rows.length && [...coordsByCity.values()].every((coords) => coords.size === 0)) {
      return res.status(404).json({ error: 'Файл data/<city>/vendings*.csv не найден' });
    }
    const csv = buildCsv(
      ['applied_city_scope', 'applied_city_filter', 'ширина', 'долгота', 'адрес', 'номер', 'название локации', 'город'],
      rows.map((task) => {
        const coordsMap = coordsByCity.get(task.city || 'Москва') || new Map();
        const coords = coordsMap.get(String(task.display_number).trim()) || { lat: '', lon: '' };
        return [cityMeta.cityScopeLabel, cityMeta.cityFilter, coords.lat, coords.lon, task.address, task.display_number, task.place_name, task.city || 'Москва'];
      }),
      { delimiter: ',' }
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=\"tasks_filtered.csv\"');
    res.send(csv);
  } catch (error) {
    handleTaskError(res, error);
  }
});

module.exports = router;
module.exports.TASK_STATUSES = TASK_STATUSES;
module.exports.validateTaskPayload = validateTaskPayload;
