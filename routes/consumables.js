const express = require('express');
const { getPool } = require('../services/db');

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

function normalizeQuantity(value) {
  const quantity = Number(String(value || '').replace(',', '.'));
  return Number.isFinite(quantity) ? Math.round(quantity * 100) / 100 : NaN;
}

function statusLabel(value) {
  return STATUSES.find((item) => item.value === value)?.label || value;
}

function csvEscape(value) {
  let str = String(value ?? '');
  if (/^[=+\-@]/.test(str)) str = `'${str}`;
  if (/[";\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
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
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_consumables_status (status),
      INDEX idx_consumables_fio (fio),
      INDEX idx_consumables_item_name (item_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`).catch((error) => {
      consumablesTablePromise = null;
      throw error;
    });
  }

  await consumablesTablePromise;
  return pool;
}

function mapRecord(row) {
  return {
    id: row.id,
    fio: row.fio,
    itemName: row.item_name,
    quantity: Number(row.quantity || 0),
    status: row.status,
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

  return { value: result };
}

router.get('/meta', (req, res) => {
  res.json({ statuses: STATUSES });
});

router.get('/', async (req, res) => {
  try {
    const pool = await ensureConsumablesTable();
    const q = normalizeText(req.query.q || '');
    const status = normalizeText(req.query.status || '');

    let sql = `SELECT id, fio, item_name, quantity, status, created_at, updated_at
      FROM consumables_records
      WHERE 1=1`;
    const params = [];

    if (q) {
      sql += ' AND CONCAT_WS(\' \', fio, item_name) LIKE ?';
      params.push(`%${q}%`);
    }
    if (status) {
      sql += ' AND status = ?';
      params.push(status);
    }

    sql += ' ORDER BY created_at DESC, id DESC';
    const [rows] = await pool.query(sql, params);
    res.json(rows.map(mapRecord));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const validation = validatePayload(req.body || {});
    if (validation.error) return res.status(400).json({ error: validation.error });

    const pool = await ensureConsumablesTable();
    const { fio, itemName, quantity, status } = validation.value;
    const [result] = await pool.query(
      'INSERT INTO consumables_records (fio, item_name, quantity, status) VALUES (?, ?, ?, ?)',
      [fio, itemName, quantity, status]
    );
    const [rows] = await pool.query(
      'SELECT id, fio, item_name, quantity, status, created_at, updated_at FROM consumables_records WHERE id = ?',
      [result.insertId]
    );

    res.json({ success: true, record: mapRecord(rows[0]) });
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

    const pool = await ensureConsumablesTable();
    const { fio, itemName, quantity, status } = validation.value;
    await pool.query(
      'UPDATE consumables_records SET fio = ?, item_name = ?, quantity = ?, status = ? WHERE id = ?',
      [fio, itemName, quantity, status, id]
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.patch('/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });

    const validation = validatePayload(req.body || {}, true);
    if (validation.error) return res.status(400).json({ error: validation.error });
    if (!validation.value.status) return res.status(400).json({ error: 'Статус обязателен' });

    const pool = await ensureConsumablesTable();
    await pool.query('UPDATE consumables_records SET status = ? WHERE id = ?', [validation.value.status, id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'id обязателен' });
    const pool = await ensureConsumablesTable();
    await pool.query('DELETE FROM consumables_records WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/export.csv', async (req, res) => {
  try {
    const pool = await ensureConsumablesTable();
    const [rows] = await pool.query(
      `SELECT id, fio, item_name, quantity, status, created_at, updated_at
       FROM consumables_records
       ORDER BY created_at DESC, id DESC`
    );

    const lines = [['ФИО', 'Количество', 'Что выдано', 'Статус', 'Дата выдачи'].map(csvEscape).join(';')];
    for (const row of rows) {
      lines.push([
        row.fio,
        Number(row.quantity || 0).toString().replace('.', ','),
        row.item_name,
        statusLabel(row.status),
        formatDateTime(row.created_at)
      ].map(csvEscape).join(';'));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="consumables.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
