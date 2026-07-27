const fs = require('fs');
const path = require('path');
const { listCities, resolveCity, cityKey, cityFolderCode } = require('./cityDirectory');
const { getVendingsIndex } = require('./vendingsIndexService');
const { sendPolygonStatsNewPoints } = require('./telegramService');

function normalizeDisplayNumber(value = '') {
  return String(value || '').trim().replace(/\.0+$/, '');
}

function pointKey(point = {}) {
  return `${cityKey(point.city || 'Москва')}::${normalizeDisplayNumber(point.displayNumber)}`;
}

function activeCityNames() {
  return listCities().filter((city) => city.isActive !== false).map((city) => city.name);
}

function resolveDataDir(dataDir, city) {
  const code = cityFolderCode(city || 'Москва');
  const knownCodes = new Set(listCities().map((item) => cityFolderCode(item.name)));
  return path.basename(dataDir) === code
    ? dataDir
    : path.join(knownCodes.has(path.basename(dataDir)) ? path.dirname(dataDir) : dataDir, code);
}

function collectPolygonStatsPoints(dataDir, cities = activeCityNames()) {
  const dirs = [dataDir, ...cities.map((city) => resolveDataDir(dataDir, city))];
  const points = new Map();
  [...new Set(dirs.map((dir) => path.resolve(dir)))].forEach((dir) => {
    const index = getVendingsIndex(dir);
    (index.rows || []).forEach((row) => {
      const displayNumber = normalizeDisplayNumber(row.displayNumber);
      if (!displayNumber || row.isHiddenInVendings) return;
      const city = resolveCity(row.city || 'Москва') || row.city || 'Москва';
      const point = {
        displayNumber,
        city,
        placeName: String(row.placeName || row.name || '').trim(),
        address: String(row.address || '').trim(),
        status: String(row.status || '').trim().toLowerCase(),
      };
      const key = pointKey(point);
      if (!points.has(key)) points.set(key, point);
    });
  });
  return points;
}

function readState(statePath) {
  if (!statePath || !fs.existsSync(statePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return { ...parsed, seen: Array.isArray(parsed.seen) ? parsed.seen : [] };
  } catch (_error) {
    return null;
  }
}

function writeState(statePath, seen, now = new Date()) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const payload = { updatedAt: now.toISOString(), seen: [...seen].sort() };
  const temporaryPath = `${statePath}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(payload, null, 2)}\n`);
  fs.renameSync(temporaryPath, statePath);
  return payload;
}

function newPointsTelegramText(points = []) {
  const visible = points.slice(0, 20);
  const lines = visible.map((point) => {
    const location = [point.placeName, point.address].filter(Boolean).join(' — ').slice(0, 140);
    return `• ${point.displayNumber} · ${point.city}${location ? ` · ${location}` : ''}`;
  });
  if (points.length > visible.length) lines.push(`…и ещё ${points.length - visible.length}`);
  return [`🆕 Новые точки на карте полигонов: ${points.length}`, ...lines].join('\n');
}

async function checkPolygonStatsNewPoints(targetApp, options = {}) {
  const dataDir = options.dataDir || targetApp.locals.polygonStatsDataDir;
  const statePath = options.statePath || targetApp.locals.polygonStatsNewPointsStatePath || path.join(dataDir, 'polygon-stats-new-points.json');
  const collectPoints = options.collectPoints || (() => collectPolygonStatsPoints(dataDir, options.cities));
  const sendNotification = options.sendNotification || sendPolygonStatsNewPoints;
  const points = await collectPoints();
  const current = points instanceof Map ? points : new Map((points || []).map((point) => [pointKey(point), point]));
  const state = readState(statePath);
  if (!state) {
    writeState(statePath, new Set(current.keys()), options.now || new Date());
    return { initialized: true, checked: current.size, newPoints: [], sent: false };
  }
  const seen = new Set(state.seen);
  const newPoints = [...current.entries()].filter(([key]) => !seen.has(key)).map(([, point]) => point);
  let notification = { skipped: true, reason: 'no_new_points' };
  if (newPoints.length) notification = await sendNotification(newPointsTelegramText(newPoints));
  current.forEach((_point, key) => seen.add(key));
  writeState(statePath, seen, options.now || new Date());
  return { initialized: false, checked: current.size, newPoints, sent: notification.sent === true, notification };
}

module.exports = {
  checkPolygonStatsNewPoints,
  collectPolygonStatsPoints,
  newPointsTelegramText,
  normalizeDisplayNumber,
  pointKey,
  readState,
  writeState,
};
