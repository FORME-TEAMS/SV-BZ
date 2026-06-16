const express = require('express');
const { getPool } = require('../services/db');
const fs = require('fs');
const path = require('path');
const { parseCsvFileCached, buildCsv, csvTemplate } = require('../services/csvService');
const { logAudit } = require('../services/auditService');
const { pickLatestVendingsFile } = require('../services/vendingsFileService');

const router = express.Router();

const TASK_STATUSES = ['Новая', 'В работе', 'Ожидание', 'Завершена'];
const TASK_STATUS_SET = new Set(TASK_STATUSES);

function normalizeTaskStatus(status) {
  return String(status || '').trim();
}

function validateTaskPayload(payload = {}, { requireId = false, taskId = 0 } = {}) {
  const displayNumber = String(payload.displayNumber || '').trim();
  const placeName = String(payload.placeName || '').trim();
  const address = String(payload.address || '').trim();
  const status = normalizeTaskStatus(payload.status);
  const categoryId = Number(payload.categoryId);
  const errors = [];
  if (requireId && (!Number.isInteger(taskId) || taskId <= 0)) errors.push('id обязателен');
  if (!displayNumber) errors.push('displayNumber обязателен');
  if (!placeName) errors.push('placeName обязателен');
  if (!status) errors.push('status обязателен');
  if (status && !TASK_STATUS_SET.has(status)) errors.push(`status должен быть одним из: ${TASK_STATUSES.join(', ')}`);
  if (!Number.isInteger(categoryId) || categoryId <= 0) errors.push('categoryId обязателен');
  return { valid: !errors.length, errors, value: { displayNumber, placeName, address, status, categoryId } };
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
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_task_category FOREIGN KEY (category_id) REFERENCES task_categories(id)
      ON DELETE RESTRICT ON UPDATE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

  return pool;
}

router.get('/statuses', (_req, res) => {
  res.json({ statuses: TASK_STATUSES });
});

router.get('/categories', async (req, res) => {
  try {
    const pool = await ensureTasksTables();
    const [rows] = await pool.query('SELECT id, name FROM task_categories ORDER BY name ASC');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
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
    const pool = await ensureTasksTables();
    const q = String(req.query?.q || '').trim();
    const wildcard = `%${q}%`;
    const baseSql = `SELECT t.id, t.display_number, t.place_name, t.address, t.status, t.category_id, c.name AS category_name,
      t.created_at, t.updated_at
      FROM tasks t
      INNER JOIN task_categories c ON c.id = t.category_id`;
    const [rows] = q
      ? await pool.query(`${baseSql} WHERE t.display_number LIKE ? OR t.place_name LIKE ? OR t.address LIKE ? OR t.status LIKE ? OR c.name LIKE ? ORDER BY t.created_at DESC`, [wildcard, wildcard, wildcard, wildcard, wildcard])
      : await pool.query(`${baseSql} ORDER BY t.created_at DESC`);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const check = validateTaskPayload(payload);
    if (!check.valid) return res.status(400).json({ error: check.errors.join('; '), code: 'TASK_VALIDATION_ERROR', errors: check.errors });
    const { displayNumber, placeName, address, status, categoryId } = check.value;

    const pool = await ensureTasksTables();
    const [result] = await pool.query(
      'INSERT INTO tasks (display_number, place_name, address, status, category_id) VALUES (?, ?, ?, ?, ?)',
      [displayNumber, placeName, address, status, categoryId]
    );
    const taskId = result?.insertId || '';
    await logAudit({ entityType: 'task', entityId: taskId, action: 'create', createdBy: auditUser(req), after: { id: taskId, displayNumber, placeName, address, status, categoryId } });

    res.json({ success: true, id: taskId });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const taskId = Number(req.params.id);
    const payload = req.body || {};
    const check = validateTaskPayload(payload, { requireId: true, taskId });
    if (!check.valid) return res.status(400).json({ error: check.errors.join('; '), code: 'TASK_VALIDATION_ERROR', errors: check.errors });
    const { displayNumber, placeName, address, status, categoryId } = check.value;

    const pool = await ensureTasksTables();
    await pool.query(
      'UPDATE tasks SET display_number = ?, place_name = ?, address = ?, status = ?, category_id = ? WHERE id = ?',
      [displayNumber, placeName, address, status, categoryId, taskId]
    );
    await logAudit({ entityType: 'task', entityId: taskId, action: 'update', createdBy: auditUser(req), after: { id: taskId, displayNumber, placeName, address, status, categoryId } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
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
    const [result] = await pool.query(`DELETE FROM tasks WHERE id IN (${placeholders})`, ids);
    const deleted = Number(result?.affectedRows || 0);
    await logAudit({ entityType: 'task', entityId: 'bulk', action: 'bulk_delete', createdBy: auditUser(req), after: { ids, requested: ids.length, deleted } });
    res.json({ success: true, requested: ids.length, deleted });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const taskId = Number(req.params.id);
    if (!taskId) return res.status(400).json({ error: 'id обязателен' });
    const pool = await ensureTasksTables();
    await pool.query('DELETE FROM tasks WHERE id = ?', [taskId]);
    await logAudit({ entityType: 'task', entityId: taskId, action: 'delete', createdBy: auditUser(req), after: { id: taskId } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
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

    const pool = await ensureTasksTables();
    const [taskRows] = await pool.query(
      'SELECT id, display_number, status FROM tasks WHERE category_id = ?',
      [categoryId]
    );

    const vendingsFile = pickLatestVendingsFile(path.join(process.cwd(), 'data'));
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
    await logAudit({ entityType: 'task_category', entityId: categoryId, action: 'sync_by_category', createdBy: auditUser(req), after: { categoryId, checked: taskRows.length, completed: idsToComplete.length } });

    return res.json({
      success: true,
      categoryId,
      checked: taskRows.length,
      completed: idsToComplete.length
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});


router.get('/template.csv', (req, res) => {
  const csv = csvTemplate(
    ['display_number', 'place_name', 'address', 'status', 'category'],
    [{ display_number: '12345', place_name: 'Название точки', address: 'Москва, улица 1', status: 'Новая', category: 'Сервис' }]
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tasks_template.csv"');
  res.send(csv);
});

router.get('/export/filtered.csv', async (req, res) => {
  try {
    const pool = await ensureTasksTables();
    const q = (req.query.q || '').toString().trim();
    const status = (req.query.status || '').toString().trim();
    const categoryId = Number(req.query.categoryId || 0);
    let sql = `SELECT t.display_number, t.place_name, t.address, t.status, t.category_id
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
    const [rows] = await pool.query(sql, params);

    const vendingsFile = pickLatestVendingsFile(path.join(process.cwd(), 'data'));
    if (!vendingsFile || !fs.existsSync(vendingsFile.fullPath)) {
      return res.status(404).json({ error: 'Файл data/vendings*.csv не найден' });
    }

    const coordsMap = await buildCoordsMap(vendingsFile.fullPath);
    const csv = buildCsv(
      ['ширина', 'долгота', 'адрес', 'номер', 'название локации'],
      rows.map((task) => {
        const coords = coordsMap.get(String(task.display_number).trim()) || { lat: '', lon: '' };
        return [coords.lat, coords.lon, task.address, task.display_number, task.place_name];
      }),
      { delimiter: ',' }
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=\"tasks_filtered.csv\"');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
module.exports.TASK_STATUSES = TASK_STATUSES;
module.exports.validateTaskPayload = validateTaskPayload;
