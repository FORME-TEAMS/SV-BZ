const fs = require('fs');
const path = require('path');
const { parseCsvFile } = require('./csvService');
const { getVendingsIndex } = require('./vendingsIndexService');
const { cityFolderCode, listCities, resolveCity } = require('./cityDirectory');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
const DEFAULT_CITY = 'Москва';

function normalizeText(value = '') {
  const text = String(value ?? '').trim();
  return text === '<nil>' ? '' : text;
}

function normalizeNumberKey(value = '') {
  return String(value || '').trim().replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '') || String(value || '').trim().toLowerCase();
}

function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => String(value || '').trim().toLowerCase());
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}

function parseTaskDate(value = '') {
  const raw = normalizeText(value);
  if (!raw) return null;
  const date = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function taskAgeDays(createdAt, now = new Date()) {
  if (!createdAt) return null;
  const elapsed = Math.max(0, now.getTime() - createdAt.getTime());
  return Math.max(1, Math.ceil(elapsed / 86400000));
}

function cityDirCodes() {
  return new Set(listCities().map((city) => city.folderCode).filter(Boolean));
}

function taskCsvPath(dataDir = DEFAULT_DATA_DIR) {
  const candidates = [path.join(dataDir, 'task.csv'), path.join(dataDir, 'task.cvs')];
  if (cityDirCodes().has(path.basename(dataDir))) {
    const rootDir = path.dirname(dataDir);
    candidates.push(path.join(rootDir, 'task.csv'), path.join(rootDir, 'task.cvs'));
  }
  return candidates.find((filePath) => fs.existsSync(filePath)) || candidates[0];
}

function cityDataDir(dataDir = DEFAULT_DATA_DIR, city = DEFAULT_CITY) {
  const code = cityFolderCode(resolveCity(city || DEFAULT_CITY) || DEFAULT_CITY);
  const base = path.basename(dataDir);
  if (base === code) return dataDir;
  return path.join(dataDir, code);
}

function cityPolygonsDir(polygonsDir = DEFAULT_POLYGONS_DIR, dataDir = DEFAULT_DATA_DIR, city = DEFAULT_CITY) {
  const code = cityFolderCode(resolveCity(city || DEFAULT_CITY) || DEFAULT_CITY);
  const cityDir = cityDataDir(dataDir, city);
  if (fs.existsSync(path.join(cityDir, 'polygons'))) return path.join(cityDir, 'polygons');
  if (path.basename(polygonsDir) === 'polygons' && path.basename(path.dirname(polygonsDir)) === code) return polygonsDir;
  return polygonsDir;
}


function buildVendingsLookup(vendings) {
  const lookup = new Map();
  (vendings.rows || []).forEach((row) => {
    const rawKey = String(row.displayNumber || '').trim().toLowerCase();
    const numberKey = normalizeNumberKey(row.displayNumber);
    if (rawKey && !lookup.has(rawKey)) lookup.set(rawKey, row);
    if (numberKey && !lookup.has(numberKey)) lookup.set(numberKey, row);
  });
  return lookup;
}

function parseOpenTasks(filePath, now = new Date()) {
  if (!filePath || !fs.existsSync(filePath)) return { rows: [], fileName: filePath ? path.basename(filePath) : 'task.csv', exists: false };
  const parsed = parseCsvFile(filePath, { headers: true });
  const headers = parsed.headers || [];
  const stationIdx = findHeaderIndex(headers, [/^station_id$/, /station.*id/, /display.*number/, /vending/, /^machine/, /аппарат/, /номер/], 4);
  const taskIdx = findHeaderIndex(headers, [/^task_id$/, /task.*id/, /задач/], 1);
  const statusIdx = findHeaderIndex(headers, [/^status_name$/, /status/, /статус/], 2);
  const typeIdx = findHeaderIndex(headers, [/^task_type$/, /type/, /тип/], 3);
  const createdIdx = findHeaderIndex(headers, [/^utc_created_dttm$/, /created/, /создан/], 8);
  const closedIdx = findHeaderIndex(headers, [/^utc_closed_dttm$/, /closed/, /закрыт/], 10);
  const rows = (parsed.rows || []).map((row) => {
    const values = row.values || [];
    const createdAt = parseTaskDate(values[createdIdx]);
    const closedAt = parseTaskDate(values[closedIdx]);
    return {
      taskId: normalizeText(values[taskIdx]),
      statusName: normalizeText(values[statusIdx]),
      taskType: normalizeText(values[typeIdx]).toLowerCase(),
      stationId: normalizeText(values[stationIdx]),
      createdAt: createdAt ? createdAt.toISOString() : '',
      closedAt: closedAt ? closedAt.toISOString() : '',
      ageDays: taskAgeDays(createdAt, now)
    };
  }).filter((row) => row.stationId && !row.closedAt && !/^closed$/i.test(row.statusName));
  return { rows, fileName: path.basename(filePath), exists: true };
}

function emptyTaskStats() {
  return { openTasks: 0, averageAgeDays: 0, minAgeDays: 0, maxAgeDays: 0, totalAgeDays: 0 };
}

function finalizeTaskStats(bucket) {
  if (!bucket.openTasks) return emptyTaskStats();
  return {
    openTasks: bucket.openTasks,
    averageAgeDays: Number((bucket.totalAgeDays / bucket.openTasks).toFixed(2)),
    minAgeDays: bucket.minAgeDays,
    maxAgeDays: bucket.maxAgeDays,
    totalAgeDays: bucket.totalAgeDays
  };
}

function buildTasksPolygonStats({ dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR, city = DEFAULT_CITY, now = new Date(), taskFile = '' } = {}) {
  const resolvedCity = resolveCity(city || DEFAULT_CITY) || DEFAULT_CITY;
  const taskPath = taskFile || taskCsvPath(dataDir);
  const parsedTasks = parseOpenTasks(taskPath, now);
  const resolvedPolygonsDir = cityPolygonsDir(polygonsDir, dataDir, resolvedCity);
  const polygons = listPolygonFiles(resolvedPolygonsDir).map((name) => readPolygon(name, resolvedPolygonsDir)).filter(Boolean);
  const vendings = getVendingsIndex(cityDataDir(dataDir, resolvedCity));
  const vendingsByStation = buildVendingsLookup(vendings);
  const buckets = new Map(polygons.map((polygon) => [polygon.name, { polygon: polygon.name, openTasks: 0, totalAgeDays: 0, minAgeDays: 0, maxAgeDays: 0 }]));
  let missingVendings = 0;
  let outsidePolygons = 0;
  parsedTasks.rows.forEach((task) => {
    const vending = vendingsByStation.get(normalizeNumberKey(task.stationId)) || vendingsByStation.get(String(task.stationId || '').trim().toLowerCase());
    if (!vending || !Number.isFinite(vending.lat) || !Number.isFinite(vending.lon)) { missingVendings += 1; return; }
    const polygon = polygons.find((item) => pointInPolygonGeometry(vending.lon, vending.lat, item.geometry));
    if (!polygon) { outsidePolygons += 1; return; }
    const bucket = buckets.get(polygon.name);
    const ageDays = Number(task.ageDays || 0);
    bucket.openTasks += 1;
    bucket.totalAgeDays += ageDays;
    bucket.minAgeDays = bucket.minAgeDays ? Math.min(bucket.minAgeDays, ageDays) : ageDays;
    bucket.maxAgeDays = Math.max(bucket.maxAgeDays, ageDays);
  });
  const byPolygon = Object.fromEntries(Array.from(buckets.entries()).map(([name, bucket]) => [name, finalizeTaskStats(bucket)]));
  const totals = finalizeTaskStats(Array.from(buckets.values()).reduce((acc, bucket) => ({
    openTasks: acc.openTasks + bucket.openTasks,
    totalAgeDays: acc.totalAgeDays + bucket.totalAgeDays,
    minAgeDays: acc.minAgeDays && bucket.minAgeDays ? Math.min(acc.minAgeDays, bucket.minAgeDays) : (acc.minAgeDays || bucket.minAgeDays),
    maxAgeDays: Math.max(acc.maxAgeDays, bucket.maxAgeDays)
  }), { openTasks: 0, totalAgeDays: 0, minAgeDays: 0, maxAgeDays: 0 }));
  return { city: resolvedCity, taskFile: parsedTasks.fileName, vendingsFile: vendings.metadata?.sourceFile || '', byPolygon, totals, source: { totalOpenTasks: parsedTasks.rows.length, missingVendings, outsidePolygons } };
}

module.exports = { buildTasksPolygonStats, parseOpenTasks, taskAgeDays, taskCsvPath };
