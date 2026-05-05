const express = require('express');
const { getPool } = require('../services/db');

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

module.exports = router;
