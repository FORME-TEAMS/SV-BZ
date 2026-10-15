const { getVendingsIndex } = require('./vendingsIndexService');
const fs = require('fs');
const path = require('path');
const { parseCsvFileCached } = require('./csvService');
const { listVendingsFileNames, pickLatestVendingsFile } = require('./vendingsFileService');
const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
let cache = { key: '', data: null, ts: 0 };
const REFILL_RULES = new Map([
  [48, 10],
  [24, 4],
  [18, 4],
  [16, 4],
  [12, 4],
  [8, 2],
  [6, 2]
]);

function parseOperationsFileMeta(name, mtimeMs = 0) {
  if (Number(mtimeMs) > 0) {
    const date = new Date(Number(mtimeMs));
    const pad = (n) => String(n).padStart(2, '0');
    const displayDate = `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return { name, isoDate: date.toISOString(), displayDate };
  }
  const match = String(name || '').match(/operations_export_(\d{4})_(\d{2})_(\d{2})T(\d{2})_(\d{2})_(\d{2})/);
  if (!match) return { name, isoDate: '', displayDate: name };
  const [, y, m, d, hh, mm, ss] = match;
  return { name, isoDate: `${y}-${m}-${d}T${hh}:${mm}:${ss}Z`, displayDate: `${d}.${m}.${y} ${hh}:${mm}` };
}

function listOperationsFiles(dataDir = DEFAULT_DATA_DIR) {
  if (!fs.existsSync(dataDir)) return [];
  return fs.readdirSync(dataDir).filter((name) => /^operations_export_.*\.csv$/i.test(name)).sort().reverse();
}
function listVendingsFiles(dataDir = DEFAULT_DATA_DIR) {
  return listVendingsFileNames(dataDir);
}
function pickVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  return pickLatestVendingsFile(dataDir);
}

function pickOperationsFile(fileName = '', dataDir = DEFAULT_DATA_DIR) {
  const files = listOperationsFiles(dataDir);
  if (!files.length) return null;
  if (fileName && files.includes(fileName)) return { name: fileName, fullPath: path.join(dataDir, fileName) };
  return { name: files[0], fullPath: path.join(dataDir, files[0]) };
}

function parseRows(filePath) {
  return parseCsvFileCached(filePath, { headers: false }).rows.map((r) => r.values || []);
}


function parseRowsWithHeaders(filePath) {
  const parsed = parseCsvFileCached(filePath, { headers: true });
  return { headers: parsed.headers || [], rows: parsed.rows || [] };
}

function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => String(value || '').trim().toLowerCase());
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}

function normalizeNum(v) { return String(v || '').trim().replace(',', '.'); }
function cityKey(v) { return String(v || '').trim().toLowerCase(); }
function toNumberOrNaN(value) {
  const parsed = Number(normalizeNum(value));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
function calculateRefillTouches(cellsTotal, freeCellsCount) {
  const total = Number(cellsTotal);
  const free = Number(freeCellsCount);
  if (!Number.isFinite(total) || !Number.isFinite(free)) return 0;
  const threshold = REFILL_RULES.get(total);
  if (!Number.isFinite(threshold)) return 0;
  const delta = free - threshold;
  if (delta < 2) return 0;
  return Math.max(1, Math.floor(delta / 2));
}
function isNeedsAttention(cellsTotal, freeCellsCount) {
  const total = Number(cellsTotal);
  const free = Number(freeCellsCount);
  if (!Number.isFinite(total) || !Number.isFinite(free)) return false;
  const threshold = REFILL_RULES.get(total);
  if (!Number.isFinite(threshold)) return false;
  return (free - threshold) >= 2;
}
function isNeedsUnload(cellsTotal, freeCellsCount) {
  const total = Number(cellsTotal);
  const free = Number(freeCellsCount);
  if (!Number.isFinite(total) || !Number.isFinite(free)) return false;
  const threshold = REFILL_RULES.get(total);
  if (!Number.isFinite(threshold)) return false;
  return (threshold - free) >= 2;
}

function findColumnIndex(header, patterns, fallback) {
  const idx = header.findIndex((value) => patterns.some((pattern) => pattern.test(String(value || '').toLowerCase())));
  return idx >= 0 ? idx : fallback;
}

function normalizeDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.replace('T', ' ').slice(0, 16);
}

function buildOperationsHeatmap(fileName = '', options = {}) {
  const dataDir = options.dataDir || DEFAULT_DATA_DIR;
  const polygon = readPolygon(options.polygon || '', options.polygonsDir || DEFAULT_POLYGONS_DIR);
  const selected = pickOperationsFile(fileName, dataDir);
  const vendingsSelected = pickVendingsFile(dataDir);
  if (!selected) throw new Error('Файл operations_export_*.csv не найден в /data');
  if (!vendingsSelected || !fs.existsSync(vendingsSelected.fullPath)) throw new Error('Файл vendings*.csv не найден в /data');


  const cacheKey = `${selected.fullPath}:${options.franchiseeId || options.city || ''}:${fs.statSync(selected.fullPath).mtimeMs}:${vendingsSelected.name}:${fs.statSync(vendingsSelected.fullPath).mtimeMs}:${polygon?.name || ''}`;
  if (cache.data && cache.key === cacheKey && Date.now() - cache.ts < 60_000) return cache.data;

  const operationsRows = parseRows(selected.fullPath);
  const header = operationsRows[0] || [];

  const machineIdx = findColumnIndex(header, [/номер.*аппарат/, /аппарат/, /machine/], 6);
  const fioIdx = findColumnIndex(header, [/фио/, /оператор/, /инженер/, /сотрудник/, /employee/, /user/], 5);
  const dateIdx = findColumnIndex(header, [/дат/, /время/, /time/, /created/, /операци/], 0);
  const availableCities = new Set();
  const cityStats = { filteredByCity: 0, unknownCity: 0 };

  const aggregated = new Map();
  operationsRows.forEach((cells) => {
    const machineNumber = String(cells[machineIdx] || '').trim();
    if (!machineNumber || /номер|аппарат/i.test(machineNumber)) return;

    const fio = String(cells[fioIdx] || '').trim() || 'Не указано';
    const date = normalizeDate(cells[dateIdx]) || 'Не указана';

    if (!aggregated.has(machineNumber)) {
      aggregated.set(machineNumber, { count: 0, detailsMap: new Map() });
    }

    const machineData = aggregated.get(machineNumber);
    machineData.count += 1;
    const key = `${fio}|${date}`;
    machineData.detailsMap.set(key, {
      fio,
      date,
      count: (machineData.detailsMap.get(key)?.count || 0) + 1
    });
  });

  const coords = new Map();
  const index = getVendingsIndex(dataDir, { franchiseeId: options.franchiseeId || options.city });
  const coordinateRows = index.rows.filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon));
  if (index.rows.length && !coordinateRows.length) {
    const error = new Error('В vending нет координат. Для карты нужен источник координат по location_id. Фильтрация франшизы по ID доступна.');
    error.status = 422;
    throw error;
  }
  const allowedMachines = new Set(index.rows.map((row) => row.displayNumber));
  const allVendings = getVendingsIndex(path.dirname(vendingsSelected.fullPath));
  index.rows.forEach((row) => { if (row.franchiseeId) availableCities.add(row.franchiseeId); });
  for (const key of aggregated.keys()) {
    if (!allowedMachines.has(key)) {
      cityStats.filteredByCity += aggregated.get(key).count;
      if (!allVendings.byDisplayNumber.get(key.toLowerCase())?.franchiseeId) cityStats.unknownCity += aggregated.get(key).count;
      aggregated.delete(key);
    }
  }
  coordinateRows.forEach((row) => {
    if (row.status === 'not_responding') return;
    const { displayNumber, lat, lon, totalCells, freeCells } = row;
    coords.set(displayNumber, { lat, lon, totalCells, freeCells,
      refillTouches: calculateRefillTouches(totalCells, freeCells),
      needsAttention: isNeedsAttention(totalCells, freeCells),
      needsUnload: isNeedsUnload(totalCells, freeCells) });
  });

  const allPoints = [];
  coords.forEach((coord, displayNumber) => {
    const machineData = aggregated.get(displayNumber);
    const details = machineData
      ? Array.from(machineData.detailsMap.values()).sort((a, b) => String(b.date).localeCompare(String(a.date), 'ru'))
      : [];
    const point = {
      displayNumber,
      count: Number(machineData?.count || 0),
      needsAttention: Boolean(coord.needsAttention),
      needsUnload: Boolean(coord.needsUnload),
      totalCells: Number.isFinite(coord.totalCells) ? coord.totalCells : null,
      freeCells: Number.isFinite(coord.freeCells) ? coord.freeCells : null,
      fillPercent: Number.isFinite(coord.totalCells) && Number.isFinite(coord.freeCells) && coord.totalCells > 0
        ? Number((((coord.totalCells - coord.freeCells) / coord.totalCells) * 100).toFixed(2))
        : null,
      isFull: Number.isFinite(coord.totalCells) && Number.isFinite(coord.freeCells) && coord.totalCells > 0 ? coord.freeCells === 0 : false,
      isEmpty: Number.isFinite(coord.totalCells) && Number.isFinite(coord.freeCells) && coord.totalCells > 0 ? coord.freeCells === coord.totalCells : false,
      lat: coord.lat,
      lon: coord.lon,
      details
    };
    allPoints.push(point);
  });

  const points = allPoints
    .filter((point) => point.count > 0 || point.needsAttention || point.needsUnload)
    .filter((point) => pointInPolygonGeometry(point.lon, point.lat, polygon?.geometry));

  const maxCount = points.reduce((max, item) => Math.max(max, item.count), 0);
  const totalOperations = Array.from(aggregated.values()).reduce((sum, item) => sum + item.count, 0);
  const totalAvailableOperations = allPoints.reduce((sum, item) => sum + item.count, 0);
  const visibleOperations = points.reduce((sum, item) => sum + item.count, 0);
  const data = { city: options.city || '', operationsFile: selected.name, files: listOperationsFiles(dataDir), vendingsFile: vendingsSelected.name, selectedPolygon: polygon?.name || '', selectedPolygonGeometry: polygon?.geometry || null, polygons: listPolygonFiles(options.polygonsDir || DEFAULT_POLYGONS_DIR), cityScope: options.city ? [options.city] : [], cityStats, availableFranchisees: Array.from(availableCities).sort(), availableCities: Array.from(availableCities).sort((a, b) => a.localeCompare(b, 'ru')), totalOperations, totalAvailableOperations, visibleOperations, matchedPoints: points.length, totalAvailablePoints: allPoints.length, maxCount, points };
  cache = { key: cacheKey, data, ts: Date.now() };
  return data;
}


function listPolygonFiles(polygonsDir = DEFAULT_POLYGONS_DIR) {
  if (!fs.existsSync(polygonsDir)) return [];
  return fs.readdirSync(polygonsDir).filter((name) => /\.geojson$/i.test(name)).sort();
}

const polygonCache = new Map();
const geometryCache = new WeakMap();
function readPolygon(fileName = '', polygonsDir = DEFAULT_POLYGONS_DIR) {
  if (!fileName) return null;
  const safeName = path.basename(fileName);
  const fullPath = path.join(polygonsDir, safeName);
  if (!fs.existsSync(fullPath)) return null;
  const stat = fs.statSync(fullPath);
  const version = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  const cached = polygonCache.get(fullPath);
  if (cached?.version === version) return cached.polygon;
  const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const feature = raw.type === 'FeatureCollection' ? (raw.features || [])[0] : (raw.type === 'Feature' ? raw : null);
  const geometry = normalizePolygonGeometryCoordinates(feature?.geometry || raw.geometry);
  if (!geometry) return null;
  const polygon = { name: safeName, geometry };
  polygonCache.set(fullPath, { version, polygon });
  if (polygonCache.size > 128) polygonCache.delete(polygonCache.keys().next().value);
  return polygon;
}

function collectGeometryCoordinates(geometry) {
  const points = [];
  const visit = (value) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) {
      points.push([Number(value[0]), Number(value[1])]);
      return;
    }
    value.forEach(visit);
  };
  visit(geometry?.coordinates);
  return points;
}

function looksLikeLatLonGeoJson(geometry) {
  const points = collectGeometryCoordinates(geometry);
  if (!points.length) return false;
  const averages = points.reduce((acc, [x, y]) => ({ x: acc.x + x, y: acc.y + y }), { x: 0, y: 0 });
  const avgX = averages.x / points.length;
  const avgY = averages.y / points.length;
  return avgX > avgY && avgX >= 40 && avgX <= 75 && avgY >= 20 && avgY <= 50;
}

function swapGeometryCoordinateOrder(coordinates) {
  if (!Array.isArray(coordinates)) return coordinates;
  if (coordinates.length >= 2 && Number.isFinite(Number(coordinates[0])) && Number.isFinite(Number(coordinates[1]))) {
    return [Number(coordinates[1]), Number(coordinates[0]), ...coordinates.slice(2)];
  }
  return coordinates.map(swapGeometryCoordinateOrder);
}

function normalizePolygonGeometryCoordinates(geometry) {
  if (!geometry?.coordinates) return geometry;
  if (!looksLikeLatLonGeoJson(geometry)) return geometry;
  return { ...geometry, coordinates: swapGeometryCoordinateOrder(geometry.coordinates) };
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i][0]); const yi = Number(ring[i][1]);
    const xj = Number(ring[j][0]); const yj = Number(ring[j][1]);
    const intersect = ((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || Number.EPSILON) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonGeometry(lon, lat, geometry) {
  if (!geometry) return true;
  if (!['Polygon', 'MultiPolygon'].includes(geometry.type)) return true;
  let cached = geometryCache.get(geometry);
  if (!cached) {
    const points = collectGeometryCoordinates(geometry);
    const bounds = points.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
    cached = { bounds, points: new Map() }; geometryCache.set(geometry, cached);
  }
  const [minX, minY, maxX, maxY] = cached.bounds;
  if (lon < minX || lon > maxX || lat < minY || lat > maxY) return false;
  const key = lon + ':' + lat;
  if (cached.points.has(key)) return cached.points.get(key);
  const inPolygon = rings => pointInRing(lon, lat, rings[0] || []) && !rings.slice(1).some(ring => pointInRing(lon, lat, ring));
  const result = geometry.type === 'Polygon' ? inPolygon(geometry.coordinates || []) : (geometry.coordinates || []).some(inPolygon);
  if (cached.points.size > 5000) cached.points.clear();
  cached.points.set(key, result); return result;
}

module.exports = { buildOperationsHeatmap, listOperationsFiles, listVendingsFiles, parseOperationsFileMeta, listPolygonFiles, readPolygon, pointInPolygonGeometry };

