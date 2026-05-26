const express = require('express');
const { getPool } = require('../services/db');
const { buildCsv } = require('../services/csvService');
const { logAudit } = require('../services/auditService');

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

function normalizeText(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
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
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_red_list_indicator (indicator),
      INDEX idx_red_list_specialization (specialization),
      INDEX idx_red_list_fio (fio)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`).catch((error) => {
      redListTablePromise = null;
      throw error;
    });
  }

  await redListTablePromise;
  return pool;
}

function mapRecord(row) {
  return {
    id: row.id,
    fio: row.fio,
    reason: row.reason,
    specialization: row.specialization,
    indicator: row.indicator,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function validatePayload(payload, partial = false) {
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

  return { whereSql: conditions.join(' AND '), params };
}

async function getRedListById(pool, id) {
  const [rows] = await pool.query(
    'SELECT id, fio, reason, specialization, indicator, created_at, updated_at FROM red_list_performers WHERE id = ?',
    [id]
  );
  return rows[0] ? mapRecord(rows[0]) : null;
}

router.get('/meta', (req, res) => {
  res.json({ specializations: SPECIALIZATIONS, indicators: INDICATORS });
});

router.get('/', async (req, res) => {
  try {
    const pool = await ensureRedListTable();
    const { whereSql, params } = buildRedListWhere(req.query);

    let sql = `SELECT id, fio, reason, specialization, indicator, created_at, updated_at
      FROM red_list_performers
      WHERE ${whereSql}`;

    sql += ` ORDER BY FIELD(indicator, 'critical', 'warning', 'tolerable'), updated_at DESC, fio ASC`;

    const [rows] = await pool.query(sql, params);
    res.json(rows.map(mapRecord));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


router.get('/export.csv', async (req, res) => {
  try {
    const pool = await ensureRedListTable();
    const { whereSql, params } = buildRedListWhere(req.query);
    const [rows] = await pool.query(
      `SELECT id, fio, reason, specialization, indicator, created_at, updated_at
       FROM red_list_performers
       WHERE ${whereSql}
       ORDER BY created_at DESC, id DESC`,
      params
    );
    await logAudit({ entityType: 'red_list', entityId: 'export.csv', action: 'export_csv', createdBy: auditUser(req), after: { filters: req.query, count: rows.length } });
    const csv = buildCsv(
      ['ФИО', 'Специализация', 'Причина', 'Категория'],
      rows.map((row) => [row.fio, row.specialization, row.reason, row.indicator])
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="red-list.csv"');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const validation = validatePayload(req.body || {});
    if (validation.error) return res.status(400).json({ error: validation.error });

    const pool = await ensureRedListTable();
    const { fio, reason, specialization, indicator } = validation.value;
    const [result] = await pool.query(
      'INSERT INTO red_list_performers (fio, reason, specialization, indicator) VALUES (?, ?, ?, ?)',
      [fio, reason, specialization, indicator]
    );
    const [rows] = await pool.query(
      'SELECT id, fio, reason, specialization, indicator, created_at, updated_at FROM red_list_performers WHERE id = ?',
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

    const validation = validatePayload(req.body || {});
    if (validation.error) return res.status(400).json({ error: validation.error });

    const pool = await ensureRedListTable();
    const { fio, reason, specialization, indicator } = validation.value;
    const before = await getRedListById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    const [result] = await pool.query(
      'UPDATE red_list_performers SET fio = ?, reason = ?, specialization = ?, indicator = ? WHERE id = ?',
      [fio, reason, specialization, indicator, id]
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

    const validation = validatePayload(req.body || {}, true);
    if (validation.error) return res.status(400).json({ error: validation.error });
    if (!validation.value.indicator) return res.status(400).json({ error: 'Категория индикатора обязательна' });

    const pool = await ensureRedListTable();
    const before = await getRedListById(pool, id);
    if (!before) return res.status(404).json({ error: 'Запись красного списка не найдена' });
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
    const [result] = await pool.query('DELETE FROM red_list_performers WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Запись красного списка не найдена' });
    await logAudit({ entityType: 'red_list', entityId: id, action: 'delete', createdBy: auditUser(req), before });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
