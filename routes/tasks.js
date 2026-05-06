const express = require('express');
const { getPool } = require('../services/db');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const router = express.Router();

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
    const [rows] = await pool.query(`SELECT t.id, t.display_number, t.place_name, t.address, t.status, t.category_id, c.name AS category_name,
      t.created_at, t.updated_at
      FROM tasks t
      INNER JOIN task_categories c ON c.id = t.category_id
      ORDER BY t.created_at DESC`);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = req.body || {};
    const displayNumber = (payload.displayNumber || '').trim();
    const placeName = (payload.placeName || '').trim();
    const address = (payload.address || '').trim();
    const status = (payload.status || '').trim();
    const categoryId = Number(payload.categoryId);

    if (!displayNumber || !placeName || !status || !categoryId) {
      return res.status(400).json({ error: 'displayNumber, placeName, status и categoryId обязательны' });
    }

    const pool = await ensureTasksTables();
    await pool.query(
      'INSERT INTO tasks (display_number, place_name, address, status, category_id) VALUES (?, ?, ?, ?, ?)',
      [displayNumber, placeName, address, status, categoryId]
    );

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const taskId = Number(req.params.id);
    const payload = req.body || {};
    const displayNumber = (payload.displayNumber || '').trim();
    const placeName = (payload.placeName || '').trim();
    const address = (payload.address || '').trim();
    const status = (payload.status || '').trim();
    const categoryId = Number(payload.categoryId);

    if (!taskId || !displayNumber || !placeName || !status || !categoryId) {
      return res.status(400).json({ error: 'id, displayNumber, placeName, status и categoryId обязательны' });
    }

    const pool = await ensureTasksTables();
    await pool.query(
      'UPDATE tasks SET display_number = ?, place_name = ?, address = ?, status = ?, category_id = ? WHERE id = ?',
      [displayNumber, placeName, address, status, categoryId, taskId]
    );
    res.json({ success: true });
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
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function detectDelimiter(sampleLine) {
  const variants = [',', ';', '\t'];
  let best = ',';
  let bestCount = 0;
  for (const d of variants) {
    const count = sampleLine.split(d).length;
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

async function buildCoordsMap(csvPath) {
  const firstLine = await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(csvPath, { encoding: 'utf8' });
    const rl = readline.createInterface({ input: rs, crlfDelay: Infinity });
    let done = false;
    rl.on('line', (line) => {
      if (done) return;
      done = true;
      rl.close();
      rs.destroy();
      resolve(line || '');
    });
    rl.on('close', () => { if (!done) resolve(''); });
    rl.on('error', reject);
    rs.on('error', reject);
  });

  const delimiter = detectDelimiter(firstLine);
  const content = await fs.promises.readFile(csvPath, 'utf8');
  const map = new Map();
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split(delimiter).map((v) => v.trim().replace(/^"|"$/g, ''));
    const machine = cols[2]; // C
    const lat = cols[20]; // U
    const lon = cols[21]; // V
    if (machine) map.set(machine, { lat, lon });
  }
  return map;
}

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

    const csvPath = path.join(process.cwd(), 'data', 'vendings.csv');
    if (!fs.existsSync(csvPath)) {
      return res.status(404).json({ error: 'Файл data/vendings.csv не найден' });
    }

    const coordsMap = await buildCoordsMap(csvPath);
    const lines = ['ширина,долгота,адрес,номер,название локации'];
    for (const task of rows) {
      const coords = coordsMap.get(String(task.display_number).trim()) || { lat: '', lon: '' };
      const safe = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      lines.push([safe(coords.lat), safe(coords.lon), safe(task.address), safe(task.display_number), safe(task.place_name)].join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=\"tasks_filtered.csv\"');
    res.send('\uFEFF' + lines.join('\n'));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
