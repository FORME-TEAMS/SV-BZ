const { ensurePreparedVendings, vendingSourceVersion } = require('../services/vendingsPreparedService');
const { readPriorityFilter, normalizePriority, priorityLabel, offlineThresholdHours, matchesPriority, offlineDurationHours, exceedsOfflineThreshold } = require('../services/vendingPriority');
const { getVendingsIndex } = require('../services/vendingsIndexService');
const express = require('express');
const fs = require('fs');
const path = require('path');
const nrpRepository = require('../services/nrpRepository');
const authService = require('../services/authService');
const canAccessCity = authService.canAccessCity || (() => true);
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const { listCities, resolveCity } = require('../services/cityDirectory');
const { cityMeta } = require('../services/cityMeta');
const { recordOperationDuration, timeAsyncOperation } = require('../services/observability');
const { logAudit } = require('../services/auditService');
const reportFormDb = require('../services/reportFormDb');
const { parseCsvText } = require('../services/csvService');
const { listMarkerLayers } = require('../services/polygonMapLayers');
const { readPolygon, pointInPolygonGeometry, listPolygonFiles: listPublicMapPolygonFiles } = require('../services/heatmapService');

const polygonStatsService = require('../services/polygonStatsService');
const {
  buildPolygonStats,
  buildHiddenMachinesExport,
  buildExcludedMachinesExport,
  buildPolygonStatsHistoryViewAsync,
  buildPolygonStatsMonthlyAverageViewAsync,
  listPolygonFiles,
  recordPolygonStatsMonthlyAverageAsync,
  recordPolygonStatsSnapshotAsync
} = polygonStatsService;
const resolveCityDataDir = polygonStatsService.resolveCityDataDir || ((dataDir) => dataDir);
const resolveCityPolygonsDir = polygonStatsService.resolveCityPolygonsDir || ((polygonsDir) => polygonsDir);

const router = express.Router();
const PUBLIC_MAP_POLYGON = 'Корецкий';
const PUBLIC_MAP_MOSCOW_POLYGON = 'Катки';
const PUBLIC_MAP_CACHE_TTL_MS = Number(process.env.POLYGON_STATS_PUBLIC_MAP_CACHE_TTL_MS || 60 * 1000);
const VOBLER_REFRESH_INTERVAL_MS = Number(process.env.POLYGON_STATS_VOBLER_REFRESH_INTERVAL_MS || 5 * 60 * 1000);
const publicMapCache = new Map();
const publicMapFlights = new Map();
const markerLayerCaches = new Map();


function isPublicPolygonStatsRequest(req) {
  return req.method === 'GET' && ['/polygons', '/public-map', '/public-map/diagnostics', '/marker-layers'].includes(req.path);
}

function allowedCities(req) {
  const activeCities = listCities().filter((city) => city.isActive !== false).map((city) => city.name);
  if (!req.authUser || isPublicPolygonStatsRequest(req)) return activeCities;
  const scope = cityScopeForQuery(req.authUser);
  const names = scope.length ? scope : activeCities;
  return names.filter((city) => canAccessCity(req.authUser, city));
}

function requestedCity(req) {
  const raw = req.query.city || req.body?.city || '';
  const fallback = cityScopeForQuery(req.authUser)[0] || allowedCities(req)[0] || '76663cd1-710b-490f-aabc-997660fee3f7';
  const requested = resolveCity(raw || fallback);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requested)) {
    const error = new Error('Укажите ID франшизы');
    error.status = 400;
    throw error;
  }
  if (!isPublicPolygonStatsRequest(req) && !canAccessCity(req.authUser, requested)) {
    const error = new Error('Нет доступа к статистике полигонов выбранной франшизы');
    error.status = 403;
    throw error;
  }
  return requested;
}

function polygonStatsCityMeta(req) {
  const scope = requestedCities(req);
  const cityFilter = req.query.city || req.body?.city ? requestedCity(req) : '';
  return cityMeta({ scope, cityFilter, allCitiesLabel: 'Все доступные франшизы' });
}

function requestedCities(req) {
  if (req.query.city || req.body?.city) return [requestedCity(req)];
  return allowedCities(req);
}

function cityOptions(req, city = requestedCity(req)) {
  const dataDir = resolveCityDataDir(req.app.locals.polygonStatsDataDir, city);
  const polygonsDir = resolveCityPolygonsDir(req.app.locals.polygonStatsPolygonsDir, req.app.locals.polygonStatsDataDir, city);
  return { city, dataDir, polygonsDir };
}

function requestedCityConfigs(req) {
  const seen = new Set();
  return requestedCities(req).map((city) => cityOptions(req, city)).filter((config) => {
    const key = `${config.dataDir}::${config.polygonsDir}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function polygonStatsOptions(req) {
  const cityConfig = cityOptions(req);
  return {
    city: cityConfig.city,
    dataDir: cityConfig.dataDir,
    polygonsDir: cityConfig.polygonsDir,
    historyPath: req.app.locals.polygonStatsHistoryPath,
    monthlyPath: req.app.locals.polygonStatsMonthlyAveragesPath
  };
}

function auditUser(req) {
  return req.authUser?.login || req.authUser?.username || req.authUser?.name || '';
}

async function auditPolygonStatsExport(req, action, exports) {
  const meta = polygonStatsCityMeta(req);
  await logAudit({
    entityType: 'polygon_stats',
    entityId: action,
    action,
    createdBy: auditUser(req),
    after: {
      ...meta,
      polygon: req.query.polygon || '',
      exportedCities: exports.map((item) => item.city).filter(Boolean),
      files: exports.map((item) => item.fileName || '').filter(Boolean),
      rows: exports.reduce((sum, item) => sum + Math.max((item.csv || '').split(/\n/).length - 1, 0), 0)
    }
  });
}

router.get('/polygons', (req, res) => {
  try {
    const cities = allowedCities(req);
    const selectedConfigs = requestedCityConfigs(req);
    const polygons = Array.from(new Set(selectedConfigs.flatMap((cityConfig) => listPolygonFiles(cityConfig.polygonsDir, cityConfig.dataDir, cityConfig.city)))).sort((a, b) => a.localeCompare(b, 'ru'));
    res.json({ city: req.query.city ? requestedCity(req) : '', cities, ...polygonStatsCityMeta(req), polygons, allCities: !req.query.city && selectedConfigs.length > 1 });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


function publicIsNasMachine(item) {
  const haystack = [item.displayNumber, item.vendingType].map((value) => String(value || '').trim().toLowerCase());
  return haystack.some((value) => value === 'nas' || value === 'nas_rus' || /^nas(?:[_-]|\d|$)/.test(value));
}

function publicHasValidCells(item) {
  return Number.isFinite(item.totalCells) && Number.isFinite(item.freeCells) && item.totalCells > 0;
}

function publicIsFullMachine(item) {
  return item.status !== 'not_responding' && !publicIsNasMachine(item) && publicHasValidCells(item) && Number(item.freeCells) === 0;
}

function publicIsEmptyMachine(item) {
  return item.status !== 'not_responding' && !publicIsNasMachine(item) && publicHasValidCells(item) && Number(item.freeCells) === Number(item.totalCells);
}

function publicState(item) {
  if (item.status === 'not_responding') return 'offline';
  if (publicIsFullMachine(item)) return 'full';
  if (publicIsEmptyMachine(item)) return 'empty';
  return publicHasValidCells(item) ? 'partial' : 'unknown';
}

function publicMachineMatchesState(item, state) {
  const normalized = normalizePublicMapState(state);
  if (normalized === 'all') return true;
  if (normalized === 'problem') return item.status === 'not_responding' && item.isOfflineOver24h === true;
  if (normalized === 'offline') return item.status === 'not_responding' && item.isOfflineOver24h === true;
  if (normalized === 'full') return publicIsFullMachine(item);
  if (normalized === 'empty') return publicIsEmptyMachine(item);
  if (normalized === 'partial') return publicHasValidCells(item) && !publicIsFullMachine(item) && !publicIsEmptyMachine(item) && item.status !== 'not_responding';
  return item.status === 'not_responding' && item.isOfflineOver24h === true;
}


function polygonMapLayersDataDir(req) {
  return req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
}

function markerLayers(req) {
  return listMarkerLayers(polygonMapLayersDataDir(req));
}

function markerLayerById(req, id = '') {
  const needle = String(id || '').trim().toLowerCase();
  return markerLayers(req).find((layer) => layer.id === needle);
}

function markerCacheFor(id) {
  const key = String(id || 'marker');
  if (!markerLayerCaches.has(key)) markerLayerCaches.set(key, { checkedAt: 0, sourcePath: '', sourceMtimeMs: 0, reportFormSignature: '', polygonSignature: '', payload: null });
  return markerLayerCaches.get(key);
}

function markerFilePath(req, layer) {
  return path.join(polygonMapLayersDataDir(req), layer.fileName);
}

function escapeRegex(value = '') {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeRegex(pattern = '') {
  try { return new RegExp(pattern, 'i'); } catch (error) { return new RegExp(escapeRegex(pattern), 'i'); }
}

function markerCategoryMatches(layer, value = '') {
  return safeRegex(layer.categoryPattern || layer.label || layer.id).test(String(value || '').trim());
}

function markerDoneMatches(layer, value = '') {
  if (!layer.donePattern) return true;
  const normalized = String(value || '').trim().toLowerCase();
  if (/не\s*замен|нет|not/.test(normalized)) return false;
  return safeRegex(layer.donePattern).test(normalized);
}

function normalizeVoblerKey(value = '') {
  return String(value || '').trim().replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '') || String(value || '').trim().toLowerCase();
}

function isVoblerCategory(value = '') {
  return /воблер/i.test(String(value || '').trim());
}

function isSimCategory(value = '') {
  return /(замена\s*сим|сим|sim)/i.test(String(value || '').trim());
}

function isSimDoneValue(value = '') {
  const normalized = String(value || '').trim().toLowerCase();
  if (/не\s*замен|нет|not/.test(normalized)) return false;
  return /(замен|готов|да|done|replaced)/i.test(normalized);
}

async function parseVoblerCsv(filePath) {
  if (!fs.existsSync(filePath)) return { header: ['Широта', 'Долгота', 'Описание', 'Подпись'], rows: [], exists: false };
  const text = (await fs.promises.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
  const parsed = parseCsvText(text, { headers: true });
  const header = parsed.headers.length ? parsed.headers : ['Широта', 'Долгота', 'Описание', 'Подпись'];
  if (!parsed.headers.length && !parsed.rows.length) return { header, rows: [], exists: true };
  const lower = header.map((value) => String(value || '').trim().toLowerCase());
  const latIdx = lower.findIndex((value) => value === 'широта' || value === 'lat' || value === 'latitude');
  const lonIdx = lower.findIndex((value) => value === 'долгота' || value === 'lon' || value === 'lng' || value === 'longitude');
  const descriptionIdx = lower.findIndex((value) => value === 'описание' || value === 'description');
  const labelIdx = lower.findIndex((value) => value === 'подпись' || value === 'label' || value === 'displaynumber' || value === 'machine_number');
  const rows = parsed.rows.map((line) => {
    const values = line.values || [];
    const lat = Number(String(values[latIdx >= 0 ? latIdx : 0] || '').replace(',', '.'));
    const lon = Number(String(values[lonIdx >= 0 ? lonIdx : 1] || '').replace(',', '.'));
    const description = values[descriptionIdx >= 0 ? descriptionIdx : 2] || '';
    const label = values[labelIdx >= 0 ? labelIdx : 3] || '';
    return { values, lat, lon, description, label };
  }).filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon) && row.label);
  return { header, rows, delimiter: parsed.delimiter || ',', exists: true };
}

function serializeVoblerCsv(parsed, rows) {
  const delimiter = parsed.delimiter || ',';
  const escape = (value) => {
    const text = String(value ?? '');
    return /["\\r\\n]/.test(text) || text.includes(delimiter)
      ? `"${text.replace(/"/g, '""')}"`
      : text;
  };
  return [parsed.header.map(escape).join(delimiter), ...rows.map((row) => row.values.map(escape).join(delimiter))].join('\\n') + '\\n';
}

async function activeMarkerReportNumbers(req, layer) {
  const formCity = require('../services/reportFormCityAccess').reportCityForFranchise(publicMapSelectedPolygon(req).cityConfig.city);
  let rows = null;
  try {
    if (await reportFormDb.isReady()) rows = reportFormDb.markerReportCandidates ? await reportFormDb.markerReportCandidates(formCity) : await reportFormDb.listSubmissions({ includeDeleted: 'active' });
  } catch (error) {
    rows = null;
  }
  if (!rows) {
    const submissionsPath = req?.app?.locals?.reportFormSubmissionsPath || path.join(process.cwd(), 'data', 'report_form_submissions.json');
    try {
      rows = JSON.parse(await fs.promises.readFile(submissionsPath, 'utf8'));
    } catch (error) {
      rows = [];
    }
  }
  return new Set((Array.isArray(rows) ? rows : [])
    .filter((row) => require('../services/reportFormCityDirectory').normalizeCityName(row.city || 'Москва') === formCity && !row.deletedAt && markerCategoryMatches(layer, row.category) && markerDoneMatches(layer, row.online || row.status || row.processingStatus || ''))
    .map((row) => normalizeVoblerKey(row.machineNumber || row.machine_number || row.displayNumber || ''))
    .filter(Boolean));
}

function publicMapSelectedPolygon(req) {
  const cityConfig = cityOptions(req);
  const requestedPolygon = String(req.query.polygon || '');
  const polygonName = req.query.scope === 'franchise' && !requestedPolygon ? '' : publicMapPolygon(cityConfig.polygonsDir, requestedPolygon, cityConfig.city);
  const selectedPolygon = readPolygon(polygonName, cityConfig.polygonsDir);
  if (polygonName && !selectedPolygon) {
    const error = new Error('Полигон не найден');
    error.status = 404;
    throw error;
  }
  return { cityConfig, polygonName, selectedPolygon };
}

async function buildMarkerPayloadById(req, id, now = Date.now()) {
  const layer = markerLayerById(req, id);
  if (!layer) {
    const error = new Error('Фильтр карты не найден');
    error.status = 404;
    throw error;
  }
  return buildMarkerPublicMapPayload(req, layer, now);
}

async function buildVoblerPublicMapPayload(req, now = Date.now()) {
  return buildMarkerPayloadById(req, 'vobler', now);
}

async function buildSimPublicMapPayload(req, now = Date.now()) {
  return buildMarkerPayloadById(req, 'sim', now);
}

async function buildMarkerPublicMapPayload(req, layer, now = Date.now()) {
  const prepared = await ensurePreparedVendings(polygonMapLayersDataDir(req));
  const priority = readPriorityFilter(req.query.priority);
  const vendingIndex = getVendingsIndex(polygonMapLayersDataDir(req));
  const vendingSignature = JSON.stringify({ source: vendingIndex.source || {}, version: prepared.version });
  const filePath = markerFilePath(req, layer);
  const cache = markerCacheFor(layer.id);
  const stat = fs.existsSync(filePath) ? fs.statSync(filePath) : null;
  const { cityConfig, polygonName, selectedPolygon } = publicMapSelectedPolygon(req);
  const polygonSignature = `${cityConfig.city}::${priority}::${vendingSignature}::${polygonName}::${selectedPolygon?.name || ''}`;
  if (cache.payload && cache.sourcePath === filePath && now - (cache.reportCheckedAt || cache.checkedAt) < 5000
    && cache.sourceMtimeMs === (stat?.mtimeMs || 0) && cache.polygonSignature === polygonSignature) return cache.payload;
  const hiddenNumbers = await activeMarkerReportNumbers(req, layer);
  cache.reportCheckedAt = now;
  const reportFormSignature = [...hiddenNumbers].sort().join('|');
  if (cache.payload && cache.sourcePath === filePath && (now - cache.checkedAt) < VOBLER_REFRESH_INTERVAL_MS && cache.sourceMtimeMs === (stat?.mtimeMs || 0) && cache.reportFormSignature === reportFormSignature && cache.polygonSignature === polygonSignature) {
    return cache.payload;
  }
  const parsed = await parseVoblerCsv(filePath);
  const duplicateSeen = new Set();
  const duplicateNumberGroups = new Set();
  let duplicateRemovedCount = 0;
  const rowsWithoutDuplicates = parsed.rows.filter((row) => {
    const key = normalizeVoblerKey(row.label);
    if (!key) return true;
    if (duplicateSeen.has(key)) {
      duplicateNumberGroups.add(key);
      duplicateRemovedCount += 1;
      return false;
    }
    duplicateSeen.add(key);
    return true;
  });
  const sourceRowsCount = parsed.rows.length;
  const uniqueVoblerNumbersCount = duplicateSeen.size;
  const duplicateNumberGroupsCount = duplicateNumberGroups.size;
  const visibleRowsBeforePolygon = rowsWithoutDuplicates.filter((row) => !hiddenNumbers.has(normalizeVoblerKey(row.label)));
  const reportFormRemovedCount = rowsWithoutDuplicates.length - visibleRowsBeforePolygon.length;
  const polygonRows = selectedPolygon
    ? visibleRowsBeforePolygon.filter((row) => pointInPolygonGeometry(row.lon, row.lat, selectedPolygon.geometry))
    : visibleRowsBeforePolygon;
  const outsidePolygonCount = visibleRowsBeforePolygon.length - polygonRows.length;
  const linkedRows = polygonRows.map((row) => {
    const vending = vendingIndex.byDisplayNumber.get(String(row.label || '').trim().toLowerCase())
      || vendingIndex.byDisplayNumber.get(normalizeVoblerKey(row.label));
    return { ...row, vending };
  });
  // Marker CSV rows are the source of truth for map pins. Vendings metadata is
  // optional: don't hide a pin just because its machine number is absent from
  // the current vendings export (or its franchisee link has not been refreshed).
  const franchiseRows = linkedRows.filter((row) => !row.vending || row.vending.franchiseeId === cityConfig.city);
  const visibleRows = franchiseRows.filter((row) => matchesPriority(row.vending || {}, priority));
  const removedCount = duplicateRemovedCount + reportFormRemovedCount;
  if (parsed.exists && removedCount > 0) {
    const release = await require('../services/fileLease').acquireFileLease(filePath + '.lock');
    const temporary = filePath + '.' + require('crypto').randomUUID() + '.tmp';
    try {
      const latest = await fs.promises.stat(filePath);
      if (latest.mtimeMs === stat?.mtimeMs && latest.size === stat?.size) {
        await fs.promises.writeFile(temporary, serializeVoblerCsv(parsed, visibleRowsBeforePolygon));
        await fs.promises.rename(temporary, filePath);
      }
    } finally { await fs.promises.rm(temporary, { force: true }); await release(); }
  }
  const visibleKey = layer.id === 'vobler' ? 'visibleVobler' : (layer.id === 'sim' ? 'visibleSim' : 'visibleLayer');
  const machines = visibleRows.map((row) => ({
    displayNumber: row.label,
    placeName: row.description,
    address: '',
    status: layer.id,
    state: layer.id,
    stateLabel: layer.label,
    priority: normalizePriority(row.vending?.priority),
    priorityLabel: priorityLabel(row.vending?.priority),
    franchiseeId: row.vending?.franchiseeId || cityConfig.city,
    color: layer.color,
    totalCells: Number.isFinite(row.vending?.totalCells) ? row.vending.totalCells : null,
    freeCells: Number.isFinite(row.vending?.freeCells) ? row.vending.freeCells : null,
    dustPercent: row.vending?.dustPercent ?? null,
    isEmpty: false,
    isFull: false,
    isOfflineOver24h: false,
    offlineHours: null,
    lat: row.lat,
    lon: row.lon
  }));
  const payload = {
    success: true,
    city: cityConfig.city,
    priority,
    priorityLabel: priorityLabel(priority),
    offlineThresholdHours: offlineThresholdHours(priority),
    sourceVersion: prepared.version,
    vendingsFile: path.basename(filePath),
    selectedPolygon: selectedPolygon?.name || polygonName || '',
    excludedNrpCount: 0,
    stats: { total: sourceRowsCount, [layer.id]: machines.length, excluded: { [`${layer.id}ReportForm`]: reportFormRemovedCount, [`${layer.id}Duplicate`]: duplicateRemovedCount, outsidePolygon: outsidePolygonCount } },
    mapInfo: {
      state: layer.id,
      priority,
      filteredByPriority: franchiseRows.length - visibleRows.length,
      filteredByFranchise: linkedRows.length - franchiseRows.length,
      layer: { id: layer.id, label: layer.label, fileName: layer.fileName, color: layer.color },
      layerLabel: layer.label,
      source: path.basename(filePath),
      refreshIntervalSeconds: Math.round(VOBLER_REFRESH_INTERVAL_MS / 1000),
      sourceRows: sourceRowsCount,
      uniqueMachineNumbers: uniqueVoblerNumbersCount,
      duplicateNumberGroups: duplicateNumberGroupsCount,
      afterDuplicates: rowsWithoutDuplicates.length,
      reportFormMatches: reportFormRemovedCount,
      [visibleKey]: machines.length,
      visibleLayer: machines.length,
      removedByReportForm: reportFormRemovedCount,
      removedDuplicates: duplicateRemovedCount,
      outsidePolygon: outsidePolygonCount,
      hiddenInNrp: 0,
      offlineUnder24h: 0,
      visibleOfflineOver24hWithoutNrp: 0
    },
    count: machines.length,
    machines
  };
  cache.checkedAt = now;
  cache.sourcePath = filePath;
  cache.sourceMtimeMs = fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : 0;
  cache.reportFormSignature = reportFormSignature;
  cache.polygonSignature = polygonSignature;
  cache.payload = payload;
  return payload;
}

function preferredPublicMapPolygon(city = '') {
  return resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7') === '76663cd1-710b-490f-aabc-997660fee3f7' ? PUBLIC_MAP_MOSCOW_POLYGON : PUBLIC_MAP_POLYGON;
}

function findPolygonByName(polygons, requestedPolygon = '') {
  const requested = String(requestedPolygon || '').trim();
  if (!requested) return '';
  return polygons.find((name) => String(name || '').toLowerCase() === requested.toLowerCase())
    || polygons.find((name) => String(name || '').toLowerCase().includes(requested.toLowerCase()))
    || '';
}

function publicMapPolygon(polygonsDir, requestedPolygon = '', city = '') {
  const polygons = listPublicMapPolygonFiles(polygonsDir);
  if (!polygons.length) return '';
  const requested = String(requestedPolygon || '').trim();
  if (requested) {
    const match = findPolygonByName(polygons, requested);
    if (!match) {
      const error = new Error('Полигон не найден');
      error.status = 404;
      throw error;
    }
    return match;
  }
  const preferred = preferredPublicMapPolygon(city);
  return findPolygonByName(polygons, preferred) || findPolygonByName(polygons, PUBLIC_MAP_POLYGON) || polygons[0];
}



function publicDisplayNumberKey(value) {
  const compact = String(value || '').trim().replace(/\s+/g, '').replace(/\.0+$/, '');
  const digits = compact.replace(/\D+/g, '');
  return digits ? digits.replace(/^0+(?=\d)/, '') : compact.toLowerCase();
}

function publicNrpNumberMatches(nrpNumbers, displayNumber) {
  const raw = String(displayNumber || '').trim();
  const key = publicDisplayNumberKey(raw);
  const compact = raw.replace(/\s+/g, '').toLowerCase();
  return nrpNumbers.has(raw) || nrpNumbers.has(raw.toLowerCase()) || (compact && nrpNumbers.has(compact)) || (key && nrpNumbers.has(key));
}

function publicIsOfflineOver24h(item) {
  return item.status === 'not_responding' && item.isOfflineOver24h === true;
}

function publicVisibilityReasonText(item) {
  return String(item?.visibilityReason || '').trim().toLowerCase();
}

function publicReasonSaysHiddenInNrp(item) {
  const reason = publicVisibilityReasonText(item);
  if (/without\s+nrp|без\s+(?:nrp|нрп)/i.test(reason)) return false;
  return reason.includes('hidden from stats because nrp in db')
    || (reason.includes('nrp') && reason.includes('hidden'))
    || (reason.includes('нрп') && (reason.includes('скры') || reason.includes('баз')));
}

function publicReasonSaysUnder24h(item) {
  const reason = publicVisibilityReasonText(item);
  return reason.includes('<24')
    || reason.includes('< 24')
    || reason.includes('under 24')
    || reason.includes('меньше 24')
    || reason.includes('до 24');
}

function publicIsOfflineWithoutNrp(item, nrpNumbers, priority = 'all', now = Date.now()) {
  if (!exceedsOfflineThreshold(item, priority, now)) return false;
  if (publicReasonSaysHiddenInNrp(item)) return false;
  return !publicNrpNumberMatches(nrpNumbers, item.displayNumber);
}

function publicIsOfflineHiddenInNrp(item, nrpNumbers) {
  if (!publicIsOfflineOver24h(item)) return false;
  if (publicReasonSaysHiddenInNrp(item)) return true;
  return publicNrpNumberMatches(nrpNumbers, item.displayNumber);
}

async function activeNrpDisplayNumbers(cityScope = []) {
  try {
    const scopedCities = new Set((Array.isArray(cityScope) ? cityScope : [cityScope]).map((city) => resolveCity(city)).filter(Boolean));
    const records = await nrpRepository.listActiveRecords({ sorted: false, cityScope: [...scopedCities], numbersOnly: true });
    return new Set((records || [])
      .filter((record) => !scopedCities.size || !record.city || scopedCities.has(resolveCity(record.city || '')))
      .flatMap((record) => {
        const raw = String(record.displayNumber || '').trim();
        const key = publicDisplayNumberKey(raw);
        const compact = raw.replace(/\s+/g, '').toLowerCase();
        return [raw, raw.toLowerCase(), compact, key].filter(Boolean);
      }));
  } catch (error) {
    console.error('Polygon stats NRP lookup failed:', error.message);
    return new Set();
  }
}


function parseWorkTimeMinutes(value = '') {
  const text = String(value || '').trim();
  const match = text.match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

const moscowClockFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hour12: false });
let cachedClockMinute = -1, cachedMoscowMinutes = 0;
function moscowMinutesNow(now = new Date()) {
  const key = Math.floor(+now / 60000);
  if (key === cachedClockMinute) return cachedMoscowMinutes;
  const parts = moscowClockFormatter.formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  cachedClockMinute = key; cachedMoscowMinutes = hour * 60 + minute;
  return cachedMoscowMinutes;
}

function locationOpenState(openTime = '', closeTime = '', now = new Date()) {
  const open = parseWorkTimeMinutes(openTime);
  const close = parseWorkTimeMinutes(closeTime);
  const label = [openTime, closeTime].filter(Boolean).join('–');
  if (open === null || close === null || open === close) return { hasWorkingHours: Boolean(label), isLocationClosedNow: false, workingHours: label };
  const current = moscowMinutesNow(now);
  const isOpen = open < close ? current >= open && current < close : current >= open || current < close;
  return { hasWorkingHours: true, isLocationClosedNow: !isOpen, workingHours: label };
}

function publicMachinePayload(item, now = Date.now()) {
  const hours = offlineDurationHours(item, now);
  const openState = locationOpenState(item.locationOpenTime, item.locationCloseTime, new Date(now));
  return {
    id: item.id || '',
    franchiseeId: item.franchiseeId,
    displayNumber: item.displayNumber,
    placeName: item.placeName,
    address: item.address,
    status: item.status,
    state: publicState(item),
    totalCells: item.totalCells,
    freeCells: item.freeCells,
    dustPercent: item.dustPercent,
    isEmpty: item.isEmpty,
    isFull: item.isFull,
    priority: normalizePriority(item.priority),
    priorityLabel: priorityLabel(item.priority),
    franchiseeId: item.franchiseeId,
    isOfflineOver24h: hours !== null && hours > 24,
    offlineSince: item.offlineSince || '',
    offlineHours: hours === null ? null : Math.round(hours * 100) / 100,
    locationOpenTime: item.locationOpenTime || '',
    locationCloseTime: item.locationCloseTime || '',
    workingHours: openState.workingHours,
    hasWorkingHours: openState.hasWorkingHours,
    isLocationClosedNow: item.status === 'not_responding' && openState.isLocationClosedNow,
    visibilityReason: item.visibilityReason,
    lat: item.lat,
    lon: item.lon
  };
}

function normalizePublicMapState(state) {
  const value = String(state || '').trim().toLowerCase();
  if (value === 'problem') return 'offline';
  return ['all', 'nrp', 'offline', 'full', 'empty', 'partial'].includes(value) ? value : 'offline';
}

function publicMapCacheKey(req, state) {
  const cityConfig = cityOptions(req);
  return JSON.stringify({
    scope: req.query.scope === 'franchise' && !req.query.polygon ? 'franchise' : 'polygon',
    sourceVersion: vendingSourceVersion(polygonMapLayersDataDir(req))?.version || '',
    state: normalizePublicMapState(state),
    priority: readPriorityFilter(req.query.priority),
    polygonFiles: listPublicMapPolygonFiles(cityConfig.polygonsDir),
    city: requestedCity(req),
    dataDir: req.app.locals.polygonStatsDataDir || '',
    polygonsDir: req.app.locals.polygonStatsPolygonsDir || '',
    polygon: String(req.query.polygon || preferredPublicMapPolygon(requestedCity(req))),
  });
}

function publicMapCacheMeta(hit, generatedAt, now = Date.now()) {
  const generatedMs = Date.parse(generatedAt) || now;
  return {
    hit,
    generatedAt,
    ttlSeconds: Math.max(0, Math.round(PUBLIC_MAP_CACHE_TTL_MS / 1000)),
    ageSeconds: Math.max(0, Math.floor((now - generatedMs) / 1000)),
  };
}

function readPublicMapCache(key, now = Date.now()) {
  const cached = publicMapCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= now) {
    publicMapCache.delete(key);
    return null;
  }
  return { ...cached.payload, cache: publicMapCacheMeta(true, cached.generatedAt, now) };
}

function writePublicMapCache(key, payload, now = Date.now()) {
  const generatedAt = new Date(now).toISOString();
  const response = { ...payload, cache: publicMapCacheMeta(false, generatedAt, now) };
  if (PUBLIC_MAP_CACHE_TTL_MS > 0) {
    publicMapCache.set(key, { payload, generatedAt, expiresAt: now + PUBLIC_MAP_CACHE_TTL_MS });
    while (publicMapCache.size > 64) publicMapCache.delete(publicMapCache.keys().next().value);
  }
  return response;
}

async function buildPublicMapPayload(req, state) {
  const layer = markerLayerById(req, state);
  if (layer) return buildMarkerPublicMapPayload(req, layer);
  const prepared = await ensurePreparedVendings(polygonMapLayersDataDir(req));
  const normalizedState = normalizePublicMapState(state);
  const priority = readPriorityFilter(req.query.priority);
  const now = req.app.locals.polygonStatsNow || new Date();
  const threshold = offlineThresholdHours(priority);
  const requestedPolygon = String(req.query.polygon || '');
  const cityConfig = cityOptions(req);
  const nrpNumbers = await activeNrpDisplayNumbers([cityConfig.city]);
  const data = buildPolygonStats({
    polygon: req.query.scope === 'franchise' && !requestedPolygon ? '' : publicMapPolygon(cityConfig.polygonsDir, requestedPolygon, cityConfig.city),
    wholeFranchise: req.query.scope === 'franchise' && !requestedPolygon,
    city: cityConfig.city,
    dataDir: cityConfig.dataDir,
    polygonsDir: cityConfig.polygonsDir,
    includeMachines: true,
    machinesLimit: 0,
    includeTransientMachines: true,
    publicMapOnly: true,
    now,
    nrpDisplayNumbers: nrpNumbers
  });
  const sourceMachines = (data.machines || [])
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
  const priorityMachines = sourceMachines.filter((item) => matchesPriority(item, priority));
  const eligibleMachines = priorityMachines.filter((item) => item.status !== 'not_responding' || exceedsOfflineThreshold(item, priority, now));
  const matchingSourceMachines = normalizedState === 'nrp'
    ? eligibleMachines.filter((item) => item.status === 'not_responding')
    : normalizedState === 'offline'
      ? eligibleMachines.filter((item) => publicIsOfflineWithoutNrp(item, nrpNumbers, priority, now))
      : eligibleMachines.filter((item) => publicMachineMatchesState(item, normalizedState));
  const hiddenInNrp = normalizedState === 'offline'
    ? eligibleMachines.filter((item) => item.status === 'not_responding' && publicNrpNumberMatches(nrpNumbers, item.displayNumber)).length
    : 0;
  const machines = matchingSourceMachines.map((item) => ({ ...publicMachinePayload(item, now), inNrp: publicNrpNumberMatches(nrpNumbers, item.displayNumber) }));

  return {
    success: true,
    city: cityConfig.city,
    priority,
    priorityLabel: priorityLabel(priority),
    offlineThresholdHours: threshold,
    vendingsFile: data.vendingsFile,
    selectedPolygon: data.selectedPolygon,
    excludedNrpCount: hiddenInNrp,
    stats: data.stats,
    sourceVersion: prepared.version,
    preparedCache: { hit: prepared.cacheHit },
    mapInfo: {
      state: normalizedState,
      priority,
      offlineThresholdHours: threshold,
      filteredByPriority: sourceMachines.length - priorityMachines.length,
      offlineUnknownDuration: priorityMachines.filter((item) => item.status === 'not_responding' && offlineDurationHours(item, now) === null).length,
      offlineUnderThreshold: priorityMachines.filter((item) => item.status === 'not_responding' && offlineDurationHours(item, now) !== null && !exceedsOfflineThreshold(item, priority, now)).length,
      visibleOffline: machines.filter((item) => item.status === 'not_responding').length,
      visibleOfflineOver24h: matchingSourceMachines.filter((item) => exceedsOfflineThreshold(item, 'all', now)).length,
      visibleOfflineOver24hWithoutNrp: matchingSourceMachines.filter((item) => exceedsOfflineThreshold(item, 'all', now) && !publicNrpNumberMatches(nrpNumbers, item.displayNumber)).length,
      inNrp: machines.filter((item) => item.inNrp).length,
      hiddenInNrp,
      offlineOver24hInNrp: priorityMachines.filter((item) => exceedsOfflineThreshold(item, 'all', now) && publicNrpNumberMatches(nrpNumbers, item.displayNumber)).length,
      offlineUnder24h: priorityMachines.filter((item) => item.status === 'not_responding' && offlineDurationHours(item, now) !== null && offlineDurationHours(item, now) <= 24).length
    },
    count: machines.length,
    machines
  };
}


function emptyExcluded() {
  return { vendingType: 0, machinePrefix: 0, taxi: 0, statsLocation: 0, webArena: 0, notResponding: 0, hiddenLocation: 0, invalidCoordinates: 0, outsidePolygon: 0 };
}

function emptyNotRespondingSources() {
  return { inNrp: 0, over24WithoutNrp: 0, hiddenUnder24WithoutNrp: 0 };
}

function emptyNrpInfo() {
  return { totalNotRespondingOnPolygon: 0, inDbOnPolygon: 0, inDbNotResponding: 0, offlineOver24h: 0, offlineOver24hInDb: 0, offlineUnder24h: 0, onlineInDb: 0, onlineInDbNumbers: [] };
}

function emptyTaskStats() {
  return { openTasks: 0, averageAgeDays: 0, minAgeDays: 0, maxAgeDays: 0, totalAgeDays: 0 };
}

function combineStats(rows) {
  const stats = rows.reduce((acc, item) => {
    const source = item?.stats || {};
    acc.total += Number(source.total || 0);
    acc.online += Number(source.online || 0);
    acc.notResponding += Number(source.notResponding || 0);
    acc.availabilityTotal += Number(source.availabilityTotal || 0);
    acc.empty += Number(source.empty || 0);
    acc.full += Number(source.full || 0);
    Object.keys(acc.excluded).forEach((key) => { acc.excluded[key] += Number(source.excluded?.[key] || 0); });
    Object.keys(acc.notRespondingSources).forEach((key) => { acc.notRespondingSources[key] += Number(source.notRespondingSources?.[key] || 0); });
    Object.keys(acc.nrpInfo).filter((key) => key !== 'onlineInDbNumbers').forEach((key) => { acc.nrpInfo[key] += Number(source.nrpInfo?.[key] || 0); });
    const taskStats = source.taskStats || {};
    if (taskStats.error) acc.taskStats.error = taskStats.error;
    const openTasks = Number(taskStats.openTasks || 0);
    acc.taskStats.openTasks += openTasks;
    acc.taskStats.totalAgeDays += Number(taskStats.totalAgeDays || 0);
    if (openTasks) {
      acc.taskStats.minAgeDays = acc.taskStats.minAgeDays ? Math.min(acc.taskStats.minAgeDays, Number(taskStats.minAgeDays || 0)) : Number(taskStats.minAgeDays || 0);
      acc.taskStats.maxAgeDays = Math.max(acc.taskStats.maxAgeDays, Number(taskStats.maxAgeDays || 0));
    }
    acc.nrpInfo.onlineInDbNumbers.push(...(source.nrpInfo?.onlineInDbNumbers || []).map((number) => String(number || '')).filter(Boolean));
    return acc;
  }, { total: 0, online: 0, notResponding: 0, availabilityTotal: 0, availabilityPercent: 0, empty: 0, emptyPercent: 0, full: 0, fullPercent: 0, excluded: emptyExcluded(), notRespondingSources: emptyNotRespondingSources(), nrpInfo: emptyNrpInfo(), taskStats: emptyTaskStats() });
  stats.availabilityPercent = stats.availabilityTotal ? Number(((stats.online / stats.availabilityTotal) * 100).toFixed(2)) : 0;
  stats.emptyPercent = stats.total ? Number(((stats.empty / stats.total) * 100).toFixed(2)) : 0;
  stats.fullPercent = stats.total ? Number(((stats.full / stats.total) * 100).toFixed(2)) : 0;
  stats.nrpInfo.onlineInDbNumbers = Array.from(new Set(stats.nrpInfo.onlineInDbNumbers)).sort((a, b) => a.localeCompare(b, 'ru'));
  stats.nrpInfo.onlineInDb = stats.nrpInfo.onlineInDbNumbers.length;
  stats.taskStats.averageAgeDays = stats.taskStats.openTasks ? Number((stats.taskStats.totalAgeDays / stats.taskStats.openTasks).toFixed(2)) : 0;
  return stats;
}

function withCityPrefix(city, value) {
  return `${city} · ${value || 'Все полигоны'}`;
}

function combinePolygonStats(results) {
  if (results.length === 1) return results[0];
  const polygonBreakdown = results.flatMap((item) => (item.polygonBreakdown || []).map((row) => ({ ...row, city: item.city, label: withCityPrefix(item.city, row.label || row.polygon) })));
  return {
    city: '',
    cities: results.map((item) => item.city),
    cityLabel: 'Все доступные франшизы',
    vendingsFile: results.map((item) => `${item.city}: ${item.vendingsFile || '—'}`).join('; '),
    selectedPolygon: results[0]?.selectedPolygon || '',
    polygons: Array.from(new Set(results.flatMap((item) => item.polygons || []))).sort((a, b) => a.localeCompare(b, 'ru')),
    polygonBreakdown,
    mapPolygons: results.flatMap((item) => (item.mapPolygons || []).map((polygon) => ({ ...polygon, city: item.city, name: withCityPrefix(item.city, polygon.name) }))),
    generatedAt: new Date().toISOString(),
    listLimit: { applied: false, limit: 0, returned: results.reduce((sum, item) => sum + Number(item.listLimit?.returned || 0), 0), total: results.reduce((sum, item) => sum + Number(item.listLimit?.total || 0), 0) },
    stats: combineStats(results)
  };
}

async function buildStatsForRequest(req, { includeMachines = false } = {}) {
  const polygon = String(req.query.polygon || '');
  const configs = requestedCityConfigs(req);
  const allNrp = await nrpRepository.listActiveRecords({ sorted: false, cityScope: configs.map(config => config.city), numbersOnly: true });
  const prepared = await require('../services/taskDataCache').polygonStatsBatch(configs, { polygon, includeMachines, nrp: allNrp, now: req.app.locals.polygonStatsNow || new Date() });
  const results = [];
  for (const result of prepared) {
    if (result.error) {
      if (!req.query.city && /Файл vendings\*\.csv не найден/i.test(result.error)) continue;
      if (polygon && !req.query.city && /Полигон не найден/i.test(result.error)) continue;
      throw Object.assign(new Error(result.error), { status: result.status });
    }
    results.push(result);
  }
  if (!results.length) {
    const error = new Error('Полигон не найден');
    error.status = 404;
    throw error;
  }
  const combined = combinePolygonStats(results);
  if (includeMachines && results.length > 1) combined.machines = results.flatMap((item) => (item.machines || []).map((machine) => ({ ...machine, city: item.city })));
  return combined;
}


router.get('/marker-layers', (req, res) => {
  try {
    res.json({ layers: markerLayers(req) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/public-map/diagnostics', async (req, res) => {
  try {
    const payload = await buildPublicMapPayload(req, 'problem');
    res.json({
      city: requestedCity(req),
      vendingsFile: payload.vendingsFile,
      selectedPolygon: payload.selectedPolygon,
      hiddenNrp: payload.mapInfo.hiddenInNrp,
      inNrp: payload.mapInfo.inNrp,
      offlineUnder24h: payload.mapInfo.offlineUnder24h,
      offlineOver24hWithoutNrp: payload.mapInfo.visibleOfflineOver24hWithoutNrp,
      invalidCoords: Number(payload.stats?.excluded?.invalidCoordinates || 0),
      mapInfo: payload.mapInfo
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/public-map', async (req, res) => {
  const send = payload => { const source = vendingSourceVersion(polygonMapLayersDataDir(req)); return res.json({ ...payload, sourceUpdatedAt: source && source.version === payload.sourceVersion ? new Date(source.mtimeMs).toISOString() : null, checkedAt: new Date().toISOString() }); };
  try {
    const state = String(req.query.state || 'problem');
    if (markerLayerById(req, state)) return send(await buildPublicMapPayload(req, state));
    const cacheKey = publicMapCacheKey(req, state);
    const cached = readPublicMapCache(cacheKey);
    if (cached) return send(cached);
    let pending = publicMapFlights.get(cacheKey);
    if (!pending) {
      pending = buildPublicMapPayload(req, state).then(payload => writePublicMapCache(cacheKey, payload));
      publicMapFlights.set(cacheKey, pending);
    }
    try { return send(await pending); }
    finally { if (publicMapFlights.get(cacheKey) === pending) publicMapFlights.delete(cacheKey); }
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/summary', async (req, res) => {
  try {
    const payload = { ...await buildStatsForRequest(req, { includeMachines: false }), ...polygonStatsCityMeta(req) };
    const serializationStartedAt = process.hrtime.bigint();
    res.json(payload);
    recordOperationDuration('polygon_stats.serialization', serializationStartedAt, { route: req.path });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


function excludedExportFileName(req) {
  const city = req.query.city ? requestedCity(req) : 'all-cities';
  const polygon = String(req.query.polygon || 'all-polygons');
  const slug = `${city}-${polygon}`.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'all';
  return `polygon-stats-excluded-machines-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
}


async function buildExcludedExportsForRequest(req, builder) {
  const polygon = String(req.query.polygon || '');
  const exports = await Promise.all(requestedCityConfigs(req).map(async (config) => {
    const nrpDisplayNumbers = await activeNrpDisplayNumbers([config.city]);
    try {
      return builder({ polygon, ...config, nrpDisplayNumbers });
    } catch (error) {
      if (!req.query.city && /Файл vendings\*\.csv не найден/i.test(error.message)) return null;
      if (polygon && !req.query.city && /Полигон не найден/i.test(error.message)) return null;
      throw error;
    }
  })).then((items) => items.filter(Boolean));
  if (!exports.length) {
    const error = new Error('Файл vendings*.csv не найден для доступных франшиз');
    error.status = 404;
    throw error;
  }
  return exports;
}

router.get('/excluded-machines/export.csv', async (req, res) => {
  try {
    const exports = await buildExcludedExportsForRequest(req, buildExcludedMachinesExport);
    await auditPolygonStatsExport(req, 'export_excluded_machines_csv', exports);
    const header = exports[0]?.headers || ['applied_city_scope', 'applied_city_filter', 'excluded_reason'];
    const body = exports.flatMap((item) => item.csv.split(/\n/).slice(1));
    const csv = [header.join(';'), ...body].join('\n');
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${excludedExportFileName(req)}"`);
    res.send(`﻿${csv}`);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/hidden-machines/export.csv', async (req, res) => {
  try {
    const exports = await buildExcludedExportsForRequest(req, buildHiddenMachinesExport);
    await auditPolygonStatsExport(req, 'export_hidden_machines_csv', exports);
    const header = exports[0]?.headers || ['applied_city_scope', 'applied_city_filter', 'excluded_reason'];
    const body = exports.flatMap((item) => item.csv.split(/\n/).slice(1));
    const csv = [header.join(';'), ...body].join('\n');
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${excludedExportFileName(req).replace('excluded', 'hidden')}"`);
    res.send(`﻿${csv}`);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/machines', async (req, res) => {
  try {
    const payload = { ...await buildStatsForRequest(req, { includeMachines: true }), ...polygonStatsCityMeta(req) };
    const serializationStartedAt = process.hrtime.bigint();
    res.json(payload);
    recordOperationDuration('polygon_stats.serialization', serializationStartedAt, { route: req.path });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/history', async (req, res) => {
  try {
    const polygon = String(req.query.polygon || '');
    const configs = requestedCityConfigs(req);
    const views = await Promise.all(configs.map((config) => buildPolygonStatsHistoryViewAsync({
      polygon,
      ...config,
      historyPath: req.app.locals.polygonStatsHistoryPath,
      limit: req.query.limit
    }).then((view) => ({ ...view, city: config.city }))));
    if (views.length <= 1) return res.json({ ...(views[0] || { history: [] }), ...polygonStatsCityMeta(req) });
    const byDate = new Map();
    views.forEach((view) => (view.history || []).forEach((row) => {
      const key = row.snapshotDate || '';
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(row);
    }));
    const history = Array.from(byDate.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([snapshotDate, rows]) => ({
      snapshotDate,
      capturedAt: rows.map((row) => row.capturedAt).filter(Boolean).sort().at(-1) || '',
      vendingsFile: rows.map((row) => row.vendingsFile).filter(Boolean).join('; '),
      polygon,
      label: polygon || 'Все полигоны',
      stats: combineStats(rows)
    }));
    const safeLimit = Math.max(1, Math.min(365, Number(req.query.limit) || 30));
    res.json({ updatedAt: history.at(-1)?.capturedAt || null, history: history.slice(-safeLimit), storage: 'combined', ...polygonStatsCityMeta(req) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});


router.get('/monthly-average', async (req, res) => {
  try {
    res.json({ ...(await buildPolygonStatsMonthlyAverageViewAsync({
      polygon: String(req.query.polygon || ''),
      ...cityOptions(req),
      month: String(req.query.month || ''),
      monthlyPath: req.app.locals.polygonStatsMonthlyAveragesPath
    })), ...polygonStatsCityMeta(req) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/monthly-average', async (req, res) => {
  try {
    const result = await recordPolygonStatsMonthlyAverageAsync(polygonStatsOptions(req));
    res.json({ success: true, average: result.average, storage: result.storage, ...polygonStatsCityMeta(req) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/snapshot', async (req, res) => {
  try {
    const result = await recordPolygonStatsSnapshotAsync(polygonStatsOptions(req));
    res.json({ success: true, snapshot: result.snapshot, storage: result.storage, ...polygonStatsCityMeta(req) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;

