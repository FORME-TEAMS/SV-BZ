const fs = require('fs');
const path = require('path');
const { parseVendings, pickVendingsFile } = require('./polygonMachineFilterService');

const DEFAULT_CITY = 'Москва';
const DEFAULT_STREET_WORKER_MACHINES_BY_CITY = {
  [DEFAULT_CITY]: [
    '97896', '91428', '92249', '97895', '97995', '97965', '97963', '92250', '92244', '97959', '91461',
    '92258', '97958', '97964', '97973', '98002', '92263', '92248', '97901', '98001', '97988'
  ]
};

function normalizeMachineNumber(value) {
  return String(value || '').trim().replace(/\s+/g, '');
}

function uniqueMachineNumbers(numbers = []) {
  const seen = new Set();
  const result = [];
  numbers.forEach((value) => {
    const displayNumber = normalizeMachineNumber(value);
    if (!displayNumber || seen.has(displayNumber)) return;
    seen.add(displayNumber);
    result.push(displayNumber);
  });
  return result;
}

function defaultStreetWorkerMachines(city = DEFAULT_CITY) {
  return uniqueMachineNumbers(DEFAULT_STREET_WORKER_MACHINES_BY_CITY[city] || []);
}

function machineStatusKind(status = '') {
  const normalized = String(status || '').trim().toLowerCase();
  if (!normalized) return 'unknown';
  if (/not[_\s-]?responding|offline|нет\s+связ|не\s+отвеч|disabled|inactive|error/.test(normalized)) return 'offline';
  return 'online';
}

function machineStatusLabel(status = '') {
  const kind = machineStatusKind(status);
  if (kind === 'online') return 'В сети';
  if (kind === 'offline') return 'Нет в сети';
  return 'Нет данных';
}

function buildVendingsIndex(dataDir) {
  const vendings = pickVendingsFile(dataDir);
  if (!vendings || !fs.existsSync(vendings.fullPath)) return { vendingsFile: '', rowsByNumber: new Map() };
  const rowsByNumber = new Map();
  parseVendings(vendings.fullPath).forEach((row) => {
    const key = normalizeMachineNumber(row.displayNumber);
    if (key && !rowsByNumber.has(key)) rowsByNumber.set(key, row);
  });
  return { vendingsFile: vendings.name, rowsByNumber };
}

function decorateStreetWorkerMachines(numbers = [], { dataDir, city = DEFAULT_CITY } = {}) {
  const { vendingsFile, rowsByNumber } = buildVendingsIndex(dataDir || path.join(process.cwd(), 'data'));
  const machines = uniqueMachineNumbers(numbers).map((displayNumber) => {
    const vending = rowsByNumber.get(displayNumber) || null;
    const status = vending?.status || '';
    const statusKind = vending ? machineStatusKind(status) : 'missing';
    return {
      displayNumber,
      city,
      foundInVendings: Boolean(vending),
      placeName: vending?.placeName || vending?.name || '',
      address: vending?.address || '',
      status,
      statusKind,
      statusLabel: statusKind === 'missing' ? 'Нет в vendings' : machineStatusLabel(status),
      lat: Number.isFinite(vending?.lat) ? vending.lat : null,
      lon: Number.isFinite(vending?.lon) ? vending.lon : null,
      totalCells: Number.isFinite(vending?.totalCells) ? vending.totalCells : null,
      freeCells: Number.isFinite(vending?.freeCells) ? vending.freeCells : null
    };
  });
  const stats = machines.reduce((acc, machine) => {
    acc.total += 1;
    if (machine.statusKind === 'online') acc.online += 1;
    else if (machine.statusKind === 'offline') acc.offline += 1;
    else if (machine.statusKind === 'missing') acc.missing += 1;
    else acc.unknown += 1;
    return acc;
  }, { total: 0, online: 0, offline: 0, missing: 0, unknown: 0 });
  return { vendingsFile, machines, stats };
}

async function ensureStreetWorkerMachinesTable(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS street_worker_machines (
    id INT AUTO_INCREMENT PRIMARY KEY,
    city VARCHAR(128) NOT NULL DEFAULT 'Москва',
    display_number VARCHAR(64) NOT NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'manual',
    created_by VARCHAR(128) NOT NULL DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_street_worker_city_display (city, display_number),
    KEY idx_street_worker_city_created (city, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
}

async function seedDefaultStreetWorkerMachines(pool, city = DEFAULT_CITY) {
  const defaults = defaultStreetWorkerMachines(city);
  if (!defaults.length) return;
  await ensureStreetWorkerMachinesTable(pool);
  for (const displayNumber of defaults) {
    await pool.query(
      `INSERT IGNORE INTO street_worker_machines (city, display_number, source, created_by) VALUES (?, ?, 'default', 'system')`,
      [city, displayNumber]
    );
  }
}

async function listStoredStreetWorkerMachineNumbers(pool, city = DEFAULT_CITY) {
  if (!pool) return defaultStreetWorkerMachines(city);
  await seedDefaultStreetWorkerMachines(pool, city);
  const [rows] = await pool.query(
    `SELECT display_number FROM street_worker_machines WHERE city = ? ORDER BY display_number + 0, display_number`,
    [city]
  );
  return uniqueMachineNumbers((rows || []).map((row) => row.display_number));
}

async function addStreetWorkerMachine(pool, { city = DEFAULT_CITY, displayNumber, createdBy = '' } = {}) {
  const clean = normalizeMachineNumber(displayNumber);
  if (!/^\d{3,}$/.test(clean)) throw new Error('Укажите номер аппарата цифрами');
  if (!pool) throw new Error('База данных недоступна, список уличников нельзя сохранить');
  await ensureStreetWorkerMachinesTable(pool);
  await pool.query(
    `INSERT INTO street_worker_machines (city, display_number, source, created_by) VALUES (?, ?, 'manual', ?)
     ON DUPLICATE KEY UPDATE display_number = VALUES(display_number)`,
    [city, clean, createdBy || '']
  );
  return clean;
}

async function buildStreetWorkersView({ pool, city = DEFAULT_CITY, dataDir } = {}) {
  const numbers = await listStoredStreetWorkerMachineNumbers(pool, city);
  return { city, numbers, ...decorateStreetWorkerMachines(numbers, { dataDir, city }), dbBacked: Boolean(pool) };
}

module.exports = {
  DEFAULT_CITY,
  DEFAULT_STREET_WORKER_MACHINES_BY_CITY,
  normalizeMachineNumber,
  defaultStreetWorkerMachines,
  machineStatusKind,
  machineStatusLabel,
  decorateStreetWorkerMachines,
  ensureStreetWorkerMachinesTable,
  listStoredStreetWorkerMachineNumbers,
  addStreetWorkerMachine,
  buildStreetWorkersView
};
