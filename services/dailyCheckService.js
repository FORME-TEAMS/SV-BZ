const fs = require('fs');
const path = require('path');
const { decodeCsvBuffer, parseCsvText } = require('./csvService');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');
const { getPool } = require('./db');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
const DEFAULT_STATE_PATH = path.join(DEFAULT_DATA_DIR, 'daily-check-state.json');
const DEFAULT_CONFIG_PATH = path.join(DEFAULT_DATA_DIR, 'daily-check-config.json');

function resolvePolygonsDir(polygonsDir = DEFAULT_POLYGONS_DIR, dataDir = DEFAULT_DATA_DIR) {
  const candidates = [polygonsDir, path.join(dataDir, 'poligons'), path.join(dataDir, 'polygons')];
  const seen = new Set();
  for (const candidate of candidates) {
    const normalized = path.resolve(candidate);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    if (fs.existsSync(normalized) && fs.readdirSync(normalized).some((name) => /\.geojson$/i.test(name))) return normalized;
  }
  return polygonsDir;
}

function todayKey(date = new Date()) { return (date instanceof Date ? date : new Date(date)).toISOString().slice(0, 10); }
function normalizeText(value) { return String(value || '').trim(); }
function normalizeNumber(value) {
  const parsed = Number(String(value || '').trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
function normalizeMachine(value) { return normalizeText(value).toLowerCase(); }
const REFILL_RULES = new Map([[48, 10], [24, 4], [18, 4], [16, 4], [12, 4], [8, 2], [6, 2]]);
function needsRefill(cellsTotal, freeCellsCount) {
  const total = Number(cellsTotal);
  const free = Number(freeCellsCount);
  if (!Number.isFinite(total) || !Number.isFinite(free)) return false;
  const threshold = REFILL_RULES.get(total);
  if (!Number.isFinite(threshold)) return false;
  return free >= threshold;
}
function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase());
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}
function newestCsvByPrefix(dataDir, prefix) {
  if (!fs.existsSync(dataDir)) return null;
  const normalizedPrefix = String(prefix || '').toLowerCase();
  const files = fs.readdirSync(dataDir)
    .filter((name) => name.toLowerCase().startsWith(normalizedPrefix) && name.toLowerCase().endsWith('.csv'))
    .map((name) => {
      const fullPath = path.join(dataDir, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
  return files[0] || null;
}
function pickVendingsMapFile(dataDir = DEFAULT_DATA_DIR) {
  const exactPath = path.join(dataDir, 'vendings_map_export_ru.csv');
  if (fs.existsSync(exactPath)) return { name: 'vendings_map_export_ru.csv', fullPath: exactPath, mtimeMs: fs.statSync(exactPath).mtimeMs };
  return newestCsvByPrefix(dataDir, 'vendings_map_export_ru');
}
function pickOperationsFile(dataDir = DEFAULT_DATA_DIR) {
  return newestCsvByPrefix(dataDir, 'operations_export_');
}
function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (error) { return fallback; }
}
function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, filePath);
  return data;
}
function getDailyCheckConfig(configPath = DEFAULT_CONFIG_PATH) {
  const config = readJson(configPath, { selectedPolygons: [], active: true });
  return { selectedPolygons: Array.isArray(config.selectedPolygons) ? config.selectedPolygons : [], active: config.active !== false };
}
function saveDailyCheckConfig({ selectedPolygons = [], active = true } = {}, configPath = DEFAULT_CONFIG_PATH) {
  return writeJson(configPath, { selectedPolygons: Array.from(new Set(selectedPolygons.map(String).filter(Boolean))).sort(), active: active !== false, updatedAt: new Date().toISOString() });
}
function parseVendingsMap(filePath) {
  const text = decodeCsvBuffer(fs.readFileSync(filePath));
  const parsed = parseCsvText(text, { headers: true });
  const headers = parsed.headers || [];
  const rows = parsed.rows || [];
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], 2);
  const placeIdx = findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], 1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], 8);
  const latIdx = findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], 20);
  const lonIdx = findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], 21);
  const totalIdx = findHeaderIndex(headers, [/cellstotal/, /cells total/, /всего.*ячеек/, /total.*cell/], 4);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], 5);
  return rows.map((row) => {
    const cells = row.values || [];
    return {
      displayNumber: normalizeText(cells[displayIdx]),
      placeName: normalizeText(cells[placeIdx]),
      address: addressIdx >= 0 ? normalizeText(cells[addressIdx]) : '',
      name: nameIdx >= 0 && nameIdx !== placeIdx ? normalizeText(cells[nameIdx]) : '',
      status: normalizeText(cells[statusIdx]).toLowerCase(),
      lat: normalizeNumber(cells[latIdx]),
      lon: normalizeNumber(cells[lonIdx]),
      totalCells: normalizeNumber(cells[totalIdx]),
      freeCells: normalizeNumber(cells[freeIdx])
    };
  }).filter((row) => row.displayNumber
    && Number.isFinite(row.lat)
    && Number.isFinite(row.lon)
    && row.status !== 'not_responding'
    && needsRefill(row.totalCells, row.freeCells));
}
function parseTouchedMachines(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return new Set();
  const text = decodeCsvBuffer(fs.readFileSync(filePath));
  const parsed = parseCsvText(text, { headers: false });
  const rows = parsed.rows || [];
  const headers = rows[0]?.values || [];
  const machineIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /аппарат/, /^machine/], 6);
  const touched = new Set();
  rows.forEach((row, index) => {
    if (index === 0) return;
    const cells = row.values || [];
    const value = normalizeMachine(cells[machineIdx]);
    if (value) touched.add(value);
  });
  return touched;
}
function emptyState(date = todayKey()) { return { date, updatedAt: null, items: [], touched: [] }; }
function readDailyCheckState(statePath = DEFAULT_STATE_PATH, date = todayKey()) {
  const state = readJson(statePath, emptyState(date));
  if (state.date !== date) return emptyState(date);
  state.items = Array.isArray(state.items) ? state.items : [];
  state.touched = Array.isArray(state.touched) ? state.touched : [];
  state.polygons = Array.isArray(state.polygons) ? state.polygons : [];
  return state;
}
function writeDailyCheckState(state, statePath = DEFAULT_STATE_PATH) { return writeJson(statePath, state); }
function buildPolygonReports(polygonBreakdown, items = [], touched = []) {
  return (polygonBreakdown || []).map((stats) => ({
    ...stats,
    items: items.filter((item) => item.polygon === stats.polygon),
    touched: touched.filter((item) => item.polygon === stats.polygon)
  }));
}

async function ensureDailyCheckTable(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS daily_check_machines (
    id INT AUTO_INCREMENT PRIMARY KEY,
    check_date VARCHAR(10) NOT NULL,
    polygon VARCHAR(255) NOT NULL DEFAULT '',
    display_number VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    payload_json JSON NULL,
    first_seen VARCHAR(64) NOT NULL,
    last_seen VARCHAR(64) NOT NULL,
    touched_at VARCHAR(64) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_daily_check_machine (check_date, polygon, display_number),
    INDEX idx_daily_check_status (check_date, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
}
async function syncStateToDb(state) {
  const pool = await getPool();
  if (!pool) return false;
  await ensureDailyCheckTable(pool);
  await pool.query('DELETE FROM daily_check_machines WHERE check_date = ?', [state.date]);
  const chunkSize = 500;
  for (let start = 0; start < state.items.length; start += chunkSize) {
    const chunk = state.items.slice(start, start + chunkSize);
    const placeholders = chunk.map(() => "(?, ?, ?, 'pending', ?, ?, ?)").join(', ');
    const params = chunk.flatMap((item) => [state.date, item.polygon, item.displayNumber, JSON.stringify(item), item.firstSeen, item.lastSeen]);
    await pool.query(`INSERT INTO daily_check_machines (check_date, polygon, display_number, status, payload_json, first_seen, last_seen)
      VALUES ${placeholders}
      ON DUPLICATE KEY UPDATE status = VALUES(status), payload_json = VALUES(payload_json), last_seen = VALUES(last_seen)`, params);
  }
  return true;
}

function resolveCollectionPolygonNames({ selectedPolygons = null, polygonsDir = DEFAULT_POLYGONS_DIR } = {}) {
  const explicit = Array.isArray(selectedPolygons) ? selectedPolygons.map(String).filter(Boolean) : [];
  if (explicit.length) return Array.from(new Set(explicit)).sort((a, b) => a.localeCompare(b, 'ru'));
  return listPolygonFiles(polygonsDir);
}

async function collectDailyCheck(options = {}) {
  const dataDir = options.dataDir || DEFAULT_DATA_DIR;
  const polygonsDir = resolvePolygonsDir(options.polygonsDir || DEFAULT_POLYGONS_DIR, dataDir);
  const statePath = options.statePath || DEFAULT_STATE_PATH;
  const configPath = options.configPath || DEFAULT_CONFIG_PATH;
  const city = options.city || '';
  const now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
  const date = todayKey(now);
  const config = options.selectedPolygons ? { selectedPolygons: options.selectedPolygons, active: true } : getDailyCheckConfig(configPath);
  const selectedPolygons = resolveCollectionPolygonNames({
    selectedPolygons: options.selectedPolygons || null,
    polygonsDir
  });
  if (!config.active) return { ...readDailyCheckState(statePath, date), city, skipped: true, reason: 'disabled' };
  if (!selectedPolygons.length) return { ...readDailyCheckState(statePath, date), city, skipped: true, reason: 'empty_polygons' };
  const vendings = pickVendingsMapFile(dataDir);
  if (!vendings) throw new Error('Файл vendings_map_export_ru.csv не найден в /data');
  const operations = pickOperationsFile(dataDir);
  const touchedSet = parseTouchedMachines(operations?.fullPath);
  const rows = parseVendingsMap(vendings.fullPath);
  const polygons = selectedPolygons.map((name) => readPolygon(name, polygonsDir)).filter(Boolean);
  const state = readDailyCheckState(statePath, date);
  const existing = new Map(state.items.map((item) => [`${item.polygon}|${item.displayNumber}`, item]));
  const currentItems = new Map();
  let added = 0;
  let touched = 0;
  const iso = now.toISOString();
  const byPolygon = new Map(polygons.map((polygon) => [polygon.name, {
    polygon: polygon.name,
    total: 0,
    pending: 0,
    withOperations: 0,
    added: 0,
    removedByOperations: 0
  }]));
  const matchedCoordinateKeys = new Set();
  const coordinateKey = (row) => `${row.displayNumber}|${row.lat}|${row.lon}`;
  polygons.forEach((polygon) => {
    rows.forEach((row) => {
      if (!pointInPolygonGeometry(row.lon, row.lat, polygon.geometry)) return;
      const polygonStats = byPolygon.get(polygon.name);
      matchedCoordinateKeys.add(coordinateKey(row));
      if (polygonStats) polygonStats.total += 1;
      const key = `${polygon.name}|${row.displayNumber}`;
      if (touchedSet.has(normalizeMachine(row.displayNumber))) {
        if (polygonStats) polygonStats.withOperations += 1;
        if (existing.has(key)) {
          const item = existing.get(key);
          state.touched.push({ ...item, touchedAt: iso, operationsFile: operations?.name || '' });
          touched += 1;
          if (polygonStats) polygonStats.removedByOperations += 1;
        }
        return;
      }
      const previous = existing.get(key);
      if (!previous) {
        added += 1;
        if (polygonStats) polygonStats.added += 1;
      }
      currentItems.set(key, { ...(previous || { ...row, polygon: polygon.name, firstSeen: iso }), ...row, polygon: polygon.name, polygonSource: 'vendings_coordinates', firstSeen: previous?.firstSeen || iso, lastSeen: iso });
    });
  });
  state.items = Array.from(currentItems.values()).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru') || normalizeMachine(a.displayNumber).localeCompare(normalizeMachine(b.displayNumber), 'ru', { numeric: true }));
  byPolygon.forEach((item) => { item.pending = 0; });
  state.items.forEach((item) => {
    const polygonStats = byPolygon.get(item.polygon);
    if (polygonStats) polygonStats.pending += 1;
  });
  state.city = city;
  state.updatedAt = iso;
  state.vendingsFile = vendings.name;
  state.operationsFile = operations?.name || '';
  const polygonBreakdown = Array.from(byPolygon.values()).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'));
  const outsidePolygons = rows.filter((row) => !matchedCoordinateKeys.has(coordinateKey(row))).length;
  state.polygons = buildPolygonReports(polygonBreakdown, state.items, state.touched);
  state.stats = {
    selectedPolygons: polygons.length,
    totalInPolygons: polygonBreakdown.reduce((sum, item) => sum + item.total, 0),
    pending: state.items.length,
    withOperations: polygonBreakdown.reduce((sum, item) => sum + item.withOperations, 0),
    outsidePolygons,
    touched: state.touched.length,
    added,
    removedByOperations: touched,
    byPolygon: polygonBreakdown
  };
  writeDailyCheckState(state, statePath);
  let storage = 'json';
  try { if (await syncStateToDb(state)) storage = 'db+json'; } catch (error) { storage = 'json'; }
  return { ...state, city, storage };
}
function getDailyCheckReport(options = {}) {
  const city = options.city || '';
  const state = readDailyCheckState(options.statePath || DEFAULT_STATE_PATH, todayKey(options.now || new Date()));
  const byPolygon = Array.isArray(state.stats?.byPolygon) ? state.stats.byPolygon : [];
  const polygons = state.polygons.length ? state.polygons : buildPolygonReports(byPolygon, state.items, state.touched);
  return { ...state, city: state.city || city, polygons, stats: { ...(state.stats || {}), pending: state.items.length, touched: state.touched.length } };
}

module.exports = {
  collectDailyCheck,
  getDailyCheckConfig,
  saveDailyCheckConfig,
  getDailyCheckReport,
  listPolygonFiles: (polygonsDir = DEFAULT_POLYGONS_DIR, dataDir = DEFAULT_DATA_DIR) => listPolygonFiles(resolvePolygonsDir(polygonsDir, dataDir)),
  resolvePolygonsDir,
  resolveCollectionPolygonNames,
  parseVendingsMap,
  parseTouchedMachines,
  buildPolygonReports,
  pickVendingsMapFile,
  pickOperationsFile,
  needsRefill
};
