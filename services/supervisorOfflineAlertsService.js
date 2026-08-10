const fs = require('fs');
const path = require('path');
const { listCities, resolveCity, cityKey } = require('./cityDirectory');
const { cityPolygonDir } = require('./polygonCityService');
const { getVendingsIndex } = require('./vendingsIndexService');
const { normalizeTelegramMention, sendSupervisorOfflineAlert } = require('./telegramService');

const DEFAULT_CONFIG_PATH = path.join(__dirname, '../data/supervisor-offline-alerts.json');

async function defaultListNrpRecords(options = {}) {
  const { listActiveRecords } = require('./nrpRepository');
  return listActiveRecords(options);
}

function normalizeDisplayNumber(value = '') {
  return String(value || '').trim().replace(/\.0+$/, '');
}

function machineKey(city, displayNumber) {
  return `${cityKey(city || 'Москва')}::${normalizeDisplayNumber(displayNumber).toLowerCase()}`;
}

function readAlertConfig(configPath = DEFAULT_CONFIG_PATH) {
  if (!fs.existsSync(configPath)) return { telegram: {}, scheduleIntervalMinutes: 5, supervisors: [] };
  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  return {
    telegram: parsed?.telegram && typeof parsed.telegram === 'object' ? parsed.telegram : {},
    scheduleIntervalMinutes: Math.max(1, Number(parsed?.scheduleIntervalMinutes) || 5),
    supervisors: Array.isArray(parsed?.supervisors) ? parsed.supervisors : [],
  };
}

function getSupervisorAlertIntervalMs(configPath = DEFAULT_CONFIG_PATH) {
  return readAlertConfig(configPath).scheduleIntervalMinutes * 60_000;
}

function polygonGeometry(raw = '') {
  const parsed = JSON.parse(String(raw || ''));
  const features = parsed.type === 'FeatureCollection' ? parsed.features || [] : [parsed];
  return features.map((feature) => feature?.geometry || feature).filter((geometry) => ['Polygon', 'MultiPolygon'].includes(geometry?.type));
}

function pointInRing(lon, lat, ring = []) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i]?.[0]);
    const yi = Number(ring[i]?.[1]);
    const xj = Number(ring[j]?.[0]);
    const yj = Number(ring[j]?.[1]);
    if (![xi, yi, xj, yj].every(Number.isFinite)) continue;
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoordinates(lon, lat, coordinates = []) {
  if (!coordinates.length || !pointInRing(lon, lat, coordinates[0])) return false;
  return !coordinates.slice(1).some((hole) => pointInRing(lon, lat, hole));
}

function pointInGeometry(lon, lat, geometry) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  if (geometry.type === 'Polygon') return pointInPolygonCoordinates(lon, lat, geometry.coordinates || []);
  return (geometry.coordinates || []).some((coordinates) => pointInPolygonCoordinates(lon, lat, coordinates));
}

function loadSupervisorScopes({ configPath = DEFAULT_CONFIG_PATH, dataDir, polygonsDir } = {}) {
  return readAlertConfig(configPath).supervisors.map((entry) => {
    const city = resolveCity(entry.city || 'Москва') || String(entry.city || 'Москва').trim();
    const polygon = path.basename(String(entry.polygon || '').trim());
    const mention = normalizeTelegramMention(entry.mention);
    if (!polygon || !mention.startsWith('@')) return null;
    const dir = cityPolygonDir(dataDir, polygonsDir, city);
    const polygonPath = path.join(dir, /\.geojson$/i.test(polygon) ? polygon : `${polygon}.geojson`);
    if (!fs.existsSync(polygonPath)) return null;
    return {
      city,
      polygon: polygon.replace(/\.geojson$/i, ''),
      mention,
      geometries: polygonGeometry(fs.readFileSync(polygonPath, 'utf8')),
    };
  }).filter((scope) => scope?.geometries.length);
}

function formatOfflineAlert(scope, machines = [], source = {}) {
  const lines = machines.map((machine) => {
    const hours = Number.isFinite(machine.offlineHours) ? `${machine.offlineHours} ч` : 'более 24 ч';
    const location = [machine.placeName, machine.address].filter(Boolean).join(' — ');
    return `• ${machine.displayNumber} · ${hours}${location ? ` · ${location}` : ''}`;
  });
  return [
    `🚨 ${scope.mention}, аппараты вне сети более 24 часов`,
    `Полигон: ${scope.polygon} · ${scope.city}`,
    `Не заведены в НРП: ${machines.length}`,
    source.file ? `Источник: ${source.file}` : '',
    ...lines,
  ].filter(Boolean).join('\n');
}

function machineChunks(machines = [], size = 25) {
  const chunks = [];
  for (let index = 0; index < machines.length; index += size) chunks.push(machines.slice(index, index + size));
  return chunks;
}

async function checkSupervisorOfflineMachines(targetApp, options = {}) {
  const dataDir = options.dataDir || targetApp.locals.polygonStatsDataDir;
  const polygonsDir = options.polygonsDir || targetApp.locals.polygonStatsPolygonsDir;
  const configPath = options.configPath || targetApp.locals.supervisorOfflineAlertsConfigPath || DEFAULT_CONFIG_PATH;
  const config = options.config || readAlertConfig(configPath);
  const scopes = options.scopes || loadSupervisorScopes({ configPath, dataDir, polygonsDir });
  const nrpRecords = await (options.listNrpRecords || defaultListNrpRecords)({ sorted: false });
  const nrpKeys = new Set((nrpRecords || []).map((record) => machineKey(record.city, record.displayNumber)));
  const getIndex = options.getVendingsIndex || getVendingsIndex;
  const send = options.sendNotification || sendSupervisorOfflineAlert;
  const results = [];

  for (const city of listCities().filter((item) => item.isActive !== false)) {
    const cityScopes = scopes.filter((scope) => cityKey(scope.city) === cityKey(city.name));
    if (!cityScopes.length) continue;
    const cityDir = path.join(dataDir, city.folderCode);
    const index = getIndex(cityDir, { now: options.now || new Date() });
    const candidates = (index.rows || []).filter((row) => row.isOfflineOver24h && !row.isHiddenInVendings && !nrpKeys.has(machineKey(city.name, row.displayNumber)));
    for (const scope of cityScopes) {
      const machines = candidates.filter((row) => scope.geometries.some((geometry) => pointInGeometry(row.lon, row.lat, geometry)));
      if (!machines.length) {
        results.push({ ...scope, machines: [], sent: false });
        continue;
      }
      const notifications = [];
      for (const chunk of machineChunks(machines)) notifications.push(await send(formatOfflineAlert(scope, chunk, index.source || {}), config.telegram));
      results.push({ city: scope.city, polygon: scope.polygon, mention: scope.mention, machines, sent: notifications.every((item) => item.sent === true), notifications });
    }
  }
  return { checkedScopes: scopes.length, alerts: results.filter((result) => result.machines.length), results };
}

function millisecondsUntilNextSupervisorAlert(now = new Date(), hours = [11, 15, 18], timezoneOffsetMinutes = 180) {
  const shiftedNow = new Date(now.getTime() + timezoneOffsetMinutes * 60_000);
  const candidates = hours.map((hour) => {
    const local = new Date(shiftedNow.getTime());
    local.setUTCHours(hour, 0, 0, 0);
    if (local <= shiftedNow) local.setUTCDate(local.getUTCDate() + 1);
    return local.getTime() - timezoneOffsetMinutes * 60_000;
  });
  return Math.min(...candidates) - now.getTime();
}

module.exports = {
  DEFAULT_CONFIG_PATH,
  checkSupervisorOfflineMachines,
  formatOfflineAlert,
  getSupervisorAlertIntervalMs,
  loadSupervisorScopes,
  machineKey,
  machineChunks,
  millisecondsUntilNextSupervisorAlert,
  pointInGeometry,
  readAlertConfig,
};
