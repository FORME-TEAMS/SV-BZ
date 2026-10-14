const { offlineInfo: vendingOfflineInfo } = require('./vendingOffline');
const { franchiseeIdForDataDir } = require('./franchiseDirectory');
const fs = require('fs');
const path = require('path');
const { parseVendings, pickVendingsFile } = require('./polygonMachineFilterService');

const DEFAULT_CITY = '76663cd1-710b-490f-aabc-997660fee3f7';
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


function parseDateMs(value) {
  const ms = Date.parse(String(value || '').trim());
  return Number.isFinite(ms) ? ms : null;
}

function latestDisconnectionStart(disconnections = '') {
  try {
    const parsed = JSON.parse(String(disconnections || '[]'));
    if (!Array.isArray(parsed)) return '';
    const starts = parsed
      .map((item) => item && !item.connection_time ? item.disconnection_time : '')
      .filter(Boolean)
      .sort((a, b) => (parseDateMs(b) || 0) - (parseDateMs(a) || 0));
    if (starts[0]) return starts[0];
    return (parsed.map((item) => item?.disconnection_time).filter(Boolean).sort((a, b) => (parseDateMs(b) || 0) - (parseDateMs(a) || 0))[0]) || '';
  } catch (_) {
    return '';
  }
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} д ${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  return `${minutes} мин`;
}

function offlineInfo(vending, statusKind, now = Date.now()) {
  if (statusKind !== 'offline' || !vending) return { offlineSince: '', offlineDurationMs: null, offlineDurationLabel: '' };
  const info = vendingOfflineInfo('not_responding', vending.disconnections, now, vending.offlineSince, vending.offlineHoursReported ?? vending.offlineHours);
  const offlineDurationMs = info.offlineHours === null ? null : info.offlineHours * 3600000;
  return { offlineSince: info.offlineSince, offlineHours: info.offlineHours, offlineDurationMs, offlineDurationLabel: formatDuration(offlineDurationMs) };
}

function buildVendingsIndex(dataDir) {
  const vendings = pickVendingsFile(dataDir);
  if (!vendings || !fs.existsSync(vendings.fullPath)) return { vendingsFile: '', rowsByNumber: new Map() };
  const rowsByNumber = new Map();
  parseVendings(vendings.fullPath).filter((row) => !row.deletedAt && (!franchiseeIdForDataDir(dataDir) || row.franchiseeId === franchiseeIdForDataDir(dataDir))).forEach((row) => {
    const key = normalizeMachineNumber(row.displayNumber);
    if (key && !rowsByNumber.has(key)) rowsByNumber.set(key, row);
  });
  return { vendingsFile: vendings.name, rowsByNumber };
}

function decorateStreetWorkerMachines(numbers = [], { dataDir, city = DEFAULT_CITY, now = Date.now() } = {}) {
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
      freeCells: Number.isFinite(vending?.freeCells) ? vending.freeCells : null,
      ...offlineInfo(vending, statusKind, now)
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

function csvEscape(value) {
  const text = String(value ?? '');
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildStreetWorkersCsv(view = {}, cityMeta = {}) {
  const headers = [
    'applied_city_scope', 'applied_city_filter', 'city', 'display_number', 'status_label', 'status_raw',
    'found_in_vendings', 'offline_since', 'offline_duration', 'place_name', 'address', 'lat', 'lon', 'free_cells', 'total_cells', 'source', 'created_by', 'created_at'
  ];
  const scope = cityMeta.cityScopeLabel || view.city || DEFAULT_CITY;
  const filter = cityMeta.cityFilter || view.city || DEFAULT_CITY;
  const rows = (view.machines || []).map((machine) => headers.map((header) => csvEscape({
    applied_city_scope: scope,
    applied_city_filter: filter,
    city: machine.city || view.city || DEFAULT_CITY,
    display_number: machine.displayNumber,
    status_label: machine.statusLabel,
    status_raw: machine.status,
    found_in_vendings: machine.foundInVendings ? 'yes' : 'no',
    offline_since: machine.offlineSince || '',
    offline_duration: machine.offlineDurationLabel || '',
    place_name: machine.placeName,
    address: machine.address,
    lat: machine.lat ?? '',
    lon: machine.lon ?? '',
    free_cells: machine.freeCells ?? '',
    total_cells: machine.totalCells ?? '',
    source: machine.source || '',
    created_by: machine.createdBy || '',
    created_at: machine.createdAt || ''
  }[header])).join(';'));
  return [headers.join(';'), ...rows].join('\n');
}

async function ensureStreetWorkerMachinesTable(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS street_worker_machines (
    id INT AUTO_INCREMENT PRIMARY KEY,
    city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7',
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

async function listStoredStreetWorkerMachines(pool, city = DEFAULT_CITY) {
  if (!pool) return defaultStreetWorkerMachines(city).map((displayNumber) => ({ displayNumber, source: 'default', createdBy: 'system', createdAt: '' }));
  await seedDefaultStreetWorkerMachines(pool, city);
  const [rows] = await pool.query(
    `SELECT display_number, source, created_by, created_at FROM street_worker_machines WHERE city = ? ORDER BY display_number + 0, display_number`,
    [city]
  );
  const seen = new Set();
  return (rows || []).reduce((items, row) => {
    const displayNumber = normalizeMachineNumber(row.display_number);
    if (!displayNumber || seen.has(displayNumber)) return items;
    seen.add(displayNumber);
    items.push({ displayNumber, source: row.source || '', createdBy: row.created_by || '', createdAt: row.created_at || '' });
    return items;
  }, []);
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

async function removeStreetWorkerMachine(pool, { city = DEFAULT_CITY, displayNumber } = {}) {
  const clean = normalizeMachineNumber(displayNumber);
  if (!/^\d{3,}$/.test(clean)) throw new Error('Укажите номер аппарата цифрами');
  if (!pool) throw new Error('База данных недоступна, список уличников нельзя изменить');
  await ensureStreetWorkerMachinesTable(pool);
  const [result] = await pool.query(`DELETE FROM street_worker_machines WHERE city = ? AND display_number = ?`, [city, clean]);
  return { displayNumber: clean, removed: Number(result?.affectedRows || 0) > 0 };
}

async function buildStreetWorkersView({ pool, city = DEFAULT_CITY, dataDir, now = Date.now() } = {}) {
  const stored = await listStoredStreetWorkerMachines(pool, city);
  const numbers = stored.map((item) => item.displayNumber);
  const metaByNumber = new Map(stored.map((item) => [item.displayNumber, item]));
  const decorated = decorateStreetWorkerMachines(numbers, { dataDir, city, now });
  decorated.machines = decorated.machines.map((machine) => ({ ...machine, ...(metaByNumber.get(machine.displayNumber) || {}) }));
  return { city, numbers, ...decorated, dbBacked: Boolean(pool) };
}

module.exports = {
  DEFAULT_CITY,
  DEFAULT_STREET_WORKER_MACHINES_BY_CITY,
  normalizeMachineNumber,
  defaultStreetWorkerMachines,
  machineStatusKind,
  machineStatusLabel,
  latestDisconnectionStart,
  formatDuration,
  offlineInfo,
  decorateStreetWorkerMachines,
  buildStreetWorkersCsv,
  ensureStreetWorkerMachinesTable,
  listStoredStreetWorkerMachineNumbers,
  listStoredStreetWorkerMachines,
  addStreetWorkerMachine,
  removeStreetWorkerMachine,
  buildStreetWorkersView
};

