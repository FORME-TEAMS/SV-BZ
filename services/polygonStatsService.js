const { offlineInfo, parseOfflineHours, refreshOfflineRows } = require('./vendingOffline');
const { normalizePriority, priorityLabel } = require('./vendingPriority');
const { franchiseeNameResolver, franchiseeName, resolveFranchiseeId, franchiseeIdForDataDir } = require('./franchiseDirectory');
const fs = require('fs');
const path = require('path');
const { parseCsvFile, csvEscape } = require('./csvService');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');
const { getPool } = require('./db');
const { pickLatestVendingsFile } = require('./vendingsFileService');
const { getVendingsIndex } = require('./vendingsIndexService');
const { cityFolderCode, listCities, resolveCity } = require('./cityDirectory');
const { buildTasksPolygonStats } = require('./tasksPolygonStats');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
const DEFAULT_HISTORY_PATH = path.join(DEFAULT_DATA_DIR, 'polygon-stats-history.json');
const DEFAULT_MONTHLY_AVERAGES_PATH = path.join(DEFAULT_DATA_DIR, 'polygon-stats-monthly-averages.json');
function knownCityDirCodes() {
  return new Set(listCities().map((city) => city.folderCode).filter(Boolean));
}
const EXCLUDED_MACHINE_PREFIXES = ['ldx', 'nas_rus'];
const EXCLUDED_MACHINE_PREFIX_LABEL = 'ldx/LDX/nas_rus';
const EXCLUDED_VENDING_TYPES = ['ldx', 'nas_rus'];
const EXCLUDED_TAXI_KEYWORDS = ['такси', 'taxi'];
const EXCLUDED_AVAILABILITY_KEYWORDS = ['вэб арена', 'veb arena', 'web arena'];
const EXCLUDED_STATS_LOCATION_KEYWORDS = ['ммнкц им с п боткина', 'московский многопрофильный научно клинический центр им с п боткина', 'семья мерман', 'синергия сокол', 'зарядная станция для курьеров'];
const NRP_COMMERCE_FRANCHISEE_IDS = new Set(String(process.env.NRP_COMMERCE_FRANCHISEE_IDS || '').split(',').map(resolveFranchiseeId).filter(Boolean));
const VENDINGS_PARSE_CACHE_LIMIT = Number(process.env.POLYGON_STATS_VENDINGS_PARSE_CACHE_LIMIT || 6);
const vendingsParseCache = new Map();


function polygonStatsCityCode(city = '') {
  return cityFolderCode(resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7'));
}

function resolveCityDataDir(dataDir = DEFAULT_DATA_DIR, city = '') {
  const code = polygonStatsCityCode(city);
  const baseName = path.basename(dataDir);
  if (baseName === code) return dataDir;
  const rootDir = knownCityDirCodes().has(baseName) ? path.dirname(dataDir) : dataDir;
  return path.join(rootDir, code);
}

function resolveCityPolygonsDir(polygonsDir = DEFAULT_POLYGONS_DIR, dataDir = DEFAULT_DATA_DIR, city = '') {
  return path.join(resolveCityDataDir(dataDir, city), 'polygons');
}

function resolveCityJsonPath(filePath, dataDir = DEFAULT_DATA_DIR, city = '') {
  return path.join(resolveCityDataDir(dataDir, city), path.basename(filePath));
}

function normalizeText(value) {
  return String(value || '').trim();
}

function normalizeNumber(value) {
  const raw = String(value ?? '').trim().replace(',', '.');
  if (!raw) return Number.NaN;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function percent(part, total) {
  if (!total) return 0;
  return Number(((Number(part || 0) / total) * 100).toFixed(2));
}

function normalizePercent(value) {
  const raw = String(value ?? '').trim().replace('%', '').replace(',', '.');
  if (!raw) return Number.NaN;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return Number.NaN;
  return Math.max(0, Math.min(100, Number(parsed.toFixed(2))));
}

function calculateDustPercent(totalCells, freeCells, explicitValue = '') {
  const explicit = normalizePercent(explicitValue);
  if (Number.isFinite(explicit)) return explicit;
  if (!Number.isFinite(totalCells) || !Number.isFinite(freeCells) || totalCells <= 0) return Number.NaN;
  return percent(Math.max(0, totalCells - freeCells), totalCells);
}

function resolveVendingsDataDir(dataDir = DEFAULT_DATA_DIR) {
  return dataDir;
}

function pickVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  return pickLatestVendingsFile(resolveVendingsDataDir(dataDir));
}

function prewarmPolygonStatsVendingsCache(dataDir = DEFAULT_DATA_DIR, options = {}) {
  const vendingsDir = resolveVendingsDataDir(dataDir);
  const vendings = pickVendingsFile(vendingsDir);
  if (!vendings || !fs.existsSync(vendings.fullPath)) return null;
  const index = getVendingsIndex(vendingsDir, options);
  return { vendingsFile: vendings.name, fullPath: vendings.fullPath, rows: index.rows.length, index: index.metadata };
}


function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase().replace(/_/g, ''));
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}

function normalizeMachinePrefix(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[\s.()[\]{}\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function hasExcludedMachinePrefix(value) {
  const normalized = normalizeMachinePrefix(value);
  return normalized.startsWith('ldx') || normalized.startsWith('nas_rus') || normalized.startsWith('nasrus');
}

function normalizeVendingType(value) {
  return normalizeMachinePrefix(value);
}

function isExcludedVendingType(value) {
  const normalized = normalizeVendingType(value);
  return normalized === 'ldx' || normalized === 'nas_rus' || normalized === 'nasrus';
}

function isExcludedStatus(value) {
  return normalizeText(value).toLowerCase() === 'not_responding';
}

function normalizeNrpDisplayNumbers(nrpDisplayNumbers) {
  if (!nrpDisplayNumbers) return null;
  const values = nrpDisplayNumbers instanceof Set ? Array.from(nrpDisplayNumbers) : Array.isArray(nrpDisplayNumbers) ? nrpDisplayNumbers : [];
  return new Set(values.map((value) => normalizeText(value)).filter(Boolean));
}

function applyNrpNotRespondingScope(rows = [], nrpDisplayNumbers = null, now = new Date()) {
  const nrpNumbers = normalizeNrpDisplayNumbers(nrpDisplayNumbers);
  if (!nrpNumbers) return rows;
  return rows.map((row) => {
    const scopedRow = { ...row, nrpScopeApplied: true };
    if (!isExcludedStatus(row.status)) return scopedRow;
    if (nrpNumbers.has(normalizeText(row.displayNumber))) return { ...scopedRow, isNrpNotResponding: true };
    if (row.isOfflineOver24h === true) return scopedRow;
    return { ...scopedRow, originalStatus: row.status, isTransientNotResponding: true };
  });
}


function notRespondingSourceStats(rows = [], nrpDisplayNumbers = null) {
  const nrpNumbers = normalizeNrpDisplayNumbers(nrpDisplayNumbers);
  const stats = { inNrp: 0, over24WithoutNrp: 0, hiddenUnder24WithoutNrp: 0 };
  if (!nrpNumbers) return stats;
  rows.forEach((row) => {
    if (!isExcludedStatus(row.originalStatus || row.status)) return;
    if (nrpNumbers.has(normalizeText(row.displayNumber))) stats.inNrp += 1;
    else if (row.isOfflineOver24h === true) stats.over24WithoutNrp += 1;
    else stats.hiddenUnder24WithoutNrp += 1;
  });
  return stats;
}


function nrpPolygonScopeStats(rows = [], polygons = [], selectedPolygon = null, nrpDisplayNumbers = null) {
  const nrpNumbers = normalizeNrpDisplayNumbers(nrpDisplayNumbers);
  const stats = {
    activeOnSite: nrpNumbers ? nrpNumbers.size : 0,
    matchedVendings: 0,
    selectedPolygon: selectedPolygon?.name || '',
    matchedSelectedPolygon: 0,
    excludedFromSelectedPolygon: 0,
    outsideSelectedPolygon: 0,
    notInVendings: 0,
    polygons: []
  };
  if (!nrpNumbers) return stats;

  const matchedNumbers = new Set();
  const polygonStats = new Map((polygons || []).map((polygon) => [polygon.name, { polygon: polygon.name, matched: 0, excludedFromStats: 0 }]));
  rows.forEach((row) => {
    const displayNumber = normalizeText(row.displayNumber);
    if (!displayNumber || !nrpNumbers.has(displayNumber)) return;
    matchedNumbers.add(displayNumber);
    const matchedPolygons = Number.isFinite(row.lat) && Number.isFinite(row.lon)
      ? (polygons || []).filter((polygon) => pointInPolygonGeometry(row.lon, row.lat, polygon.geometry))
      : [];
    matchedPolygons.forEach((polygon) => {
      const bucket = polygonStats.get(polygon.name);
      if (!bucket) return;
      bucket.matched += 1;
      if (shouldHideNotRespondingFromPolygonStats(row)) bucket.excludedFromStats += 1;
    });
    const inSelectedPolygon = !selectedPolygon || matchedPolygons.some((polygon) => polygon.name === selectedPolygon.name);
    if (inSelectedPolygon) {
      stats.matchedSelectedPolygon += 1;
      if (shouldHideNotRespondingFromPolygonStats(row)) stats.excludedFromSelectedPolygon += 1;
    } else {
      stats.outsideSelectedPolygon += 1;
    }
  });
  stats.matchedVendings = matchedNumbers.size;
  stats.notInVendings = Math.max(0, nrpNumbers.size - matchedNumbers.size);
  stats.polygons = Array.from(polygonStats.values()).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'));
  return stats;
}



function nrpInfoStats(rows = [], nrpDisplayNumbers = null) {
  const nrpNumbers = normalizeNrpDisplayNumbers(nrpDisplayNumbers);
  const info = {
    totalNotRespondingOnPolygon: 0,
    inDbOnPolygon: 0,
    inDbNotResponding: 0,
    offlineOver24h: 0,
    offlineOver24hInDb: 0,
    offlineUnder24h: 0,
    onlineInDb: 0,
    onlineInDbNumbers: []
  };
  const onlineNumbers = [];
  (rows || []).forEach((row) => {
    const displayNumber = normalizeText(row.displayNumber);
    if (!displayNumber) return;
    const inDb = nrpNumbers ? nrpNumbers.has(displayNumber) : false;
    if (inDb) info.inDbOnPolygon += 1;
    if (inDb && row.status === 'ok') onlineNumbers.push(displayNumber);
    if (!isExcludedStatus(row.originalStatus || row.status)) return;
    info.totalNotRespondingOnPolygon += 1;
    if (inDb) info.inDbNotResponding += 1;
    if (row.isOfflineOver24h === true) {
      info.offlineOver24h += 1;
      if (inDb) info.offlineOver24hInDb += 1;
    } else {
      info.offlineUnder24h += 1;
    }
  });
  info.onlineInDbNumbers = Array.from(new Set(onlineNumbers)).sort((a, b) => a.localeCompare(b, 'ru'));
  info.onlineInDb = info.onlineInDbNumbers.length;
  return info;
}

function shouldHideNotRespondingFromPolygonStats(row) {
  if (!isExcludedStatus(row.status)) return false;
  if (row.nrpScopeApplied) return row.isNrpNotResponding === true || row.isTransientNotResponding === true;
  return true;
}

function normalizeKeywordText(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasKeyword(value, keywords) {
  const normalized = normalizeKeywordText(value);
  return keywords.some((keyword) => normalized.includes(normalizeKeywordText(keyword)));
}

function hasTaxiKeyword(value) {
  return hasKeyword(value, EXCLUDED_TAXI_KEYWORDS);
}

function machineFields(machine) {
  return [machine.displayNumber, machine.placeName, machine.address, machine.name, machine.vendingType, machine.rawText];
}

function isTaxiMachine(machine) {
  if (machine && typeof machine === 'object') {
    return machineFields(machine).some(hasTaxiKeyword);
  }
  return hasTaxiKeyword(machine);
}

function isAvailabilityExcludedLocation(machine) {
  if (machine && typeof machine === 'object') {
    return machineFields(machine).some((value) => hasKeyword(value, EXCLUDED_AVAILABILITY_KEYWORDS));
  }
  return hasKeyword(machine, EXCLUDED_AVAILABILITY_KEYWORDS);
}

function isStatsExcludedLocation(machine) {
  if (machine && typeof machine === 'object') {
    return machineFields(machine).some((value) => hasKeyword(value, EXCLUDED_STATS_LOCATION_KEYWORDS));
  }
  return hasKeyword(machine, EXCLUDED_STATS_LOCATION_KEYWORDS);
}

function isNrpCommerceMachine(row = {}) {
  return NRP_COMMERCE_FRANCHISEE_IDS.has(resolveFranchiseeId(row.franchiseeId));
}

function isExcludedMachine(machine) {
  if (machine && typeof machine === 'object') {
    return [machine.displayNumber, machine.placeName, machine.address, machine.name].some(hasExcludedMachinePrefix);
  }
  return hasExcludedMachinePrefix(machine);
}

function isHiddenLocation(placeName) {
  return normalizeText(placeName).startsWith('@');
}

function isTruthyHidden(value) {
  return /^(true|1|yes|да)$/i.test(normalizeText(value));
}


function vendingsParseCacheKey(filePath, { includeRawValues = false } = {}) {
  const stat = fs.statSync(filePath);
  return JSON.stringify({ filePath: path.resolve(filePath), size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, includeRawValues });
}

function rememberVendingsParseCache(key, rows) {
  vendingsParseCache.set(key, rows);
  while (vendingsParseCache.size > VENDINGS_PARSE_CACHE_LIMIT) {
    const oldest = vendingsParseCache.keys().next().value;
    vendingsParseCache.delete(oldest);
  }
  return rows;
}

function parseVendingsForPolygonStats(filePath, { now = new Date(), includeRawValues = false, cache = true, franchiseeId = '' } = {}) {
  const lookupFranchiseeName = franchiseeNameResolver();
  const cacheKey = vendingsParseCacheKey(filePath, { includeRawValues }) + ':' + resolveFranchiseeId(franchiseeId);
  if (cache && vendingsParseCache.has(cacheKey)) {
    const cached = vendingsParseCache.get(cacheKey);
    vendingsParseCache.delete(cacheKey);
    vendingsParseCache.set(cacheKey, cached);
    return refreshOfflineRows(cached, now);
  }
  const parsed = parseCsvFile(filePath, { headers: true });
  const headers = parsed.headers || [];
  const franchiseeIdIdx = findHeaderIndex(headers, [/^franchiseeid$/], -1);
  const idIdx = findHeaderIndex(headers, [/^id$/], -1);
  const locationIdIdx = findHeaderIndex(headers, [/^locationid$/], -1);
  const deletedAtIdx = findHeaderIndex(headers, [/^deletedat$/], -1);
  const priorityIdx = findHeaderIndex(headers, [/^(?:priority|priorities|priorityname|vendingpriority|locationpriority)$/, /приоритет/], -1);
  const offlineHoursIdx = findHeaderIndex(headers, [/^offlinehours$/], -1);
  const offlineSinceIdx = findHeaderIndex(headers, [/^offlinesince$/, /^disconnectedat$/, /^lastdisconnection(?:time|at)?$/, /^disconnectiontime$/], -1);
  const rows = parsed.rows || [];
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], -1);
  const placeIdx = findHeaderIndex(headers, [/^locationname$/], -1) >= 0
    ? findHeaderIndex(headers, [/^locationname$/], -1) : findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], -1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const vendingTypeIdx = findHeaderIndex(headers, [/^vendingtype$/, /vending_type/, /тип.*вендинг/, /тип.*аппарат/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], -1);
  const latIdx = findHeaderIndex(headers, [/^latitude$/], -1) >= 0
    ? findHeaderIndex(headers, [/^latitude$/], -1) : findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], -1);
  const lonIdx = findHeaderIndex(headers, [/^longitude$/], -1) >= 0
    ? findHeaderIndex(headers, [/^longitude$/], -1) : findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], -1);
  const totalIdx = findHeaderIndex(headers, [/^cellstotal$/, /cells total/, /всего.*ячеек/, /total.*cell/], -1);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], -1);
  const dustIdx = findHeaderIndex(headers, [/запыл/, /dust/, /fill.*percent/, /filled.*percent/, /occupancy.*percent/, /процент.*заполн/], -1);
  const disconnectionsIdx = findHeaderIndex(headers, [/^disconnections$/, /отключ/, /disconnect/], -1);
  const openTimeIdx = findHeaderIndex(headers, [/locationopentime/, /open.*time/, /время.*откры/, /открыт.*с/], -1);
  const closeTimeIdx = findHeaderIndex(headers, [/locationclosetime/, /close.*time/, /время.*закры/, /закрыт.*в|до/], -1);
  const hiddenIdx = findHeaderIndex(headers, [/^hidden$/, /скрыт/], -1);

  const mappedRows = rows.filter((row) => !normalizeText(row.values?.[deletedAtIdx]) && (!franchiseeId || resolveFranchiseeId(row.values?.[franchiseeIdIdx]) === resolveFranchiseeId(franchiseeId))).map((row) => {
    const cells = row.values || [];
    const totalCells = normalizeNumber(cells[totalIdx]);
    const freeCells = normalizeNumber(cells[freeIdx]);
    const status = normalizeText(cells[statusIdx]).toLowerCase();
    const offline = offlineInfo(status, disconnectionsIdx >= 0 ? cells[disconnectionsIdx] : '', now, cells[offlineSinceIdx], cells[offlineHoursIdx]);
    const dustPercent = calculateDustPercent(totalCells, freeCells, dustIdx >= 0 ? cells[dustIdx] : '');
    return {
      rawText: [cells[displayIdx], cells[placeIdx], cells[addressIdx], cells[nameIdx], cells[vendingTypeIdx]].map(normalizeText).filter(Boolean).join(' '),
      rawValues: includeRawValues ? headers.map((_, index) => normalizeText(cells[index])) : undefined,
      displayNumber: normalizeText(cells[displayIdx]),
      id: normalizeText(cells[idIdx]),
      locationId: normalizeText(cells[locationIdIdx]),
      franchiseeId: resolveFranchiseeId(cells[franchiseeIdIdx]),
      priority: normalizePriority(cells[priorityIdx]),
      priorityLabel: priorityLabel(cells[priorityIdx]),
      priorityRaw: normalizeText(cells[priorityIdx]),
      deletedAt: normalizeText(cells[deletedAtIdx]),
      placeName: normalizeText(cells[placeIdx]),
      address: addressIdx >= 0 ? normalizeText(cells[addressIdx]) : '',
      name: nameIdx >= 0 && nameIdx !== placeIdx ? normalizeText(cells[nameIdx]) : '',
      vendingType: vendingTypeIdx >= 0 ? normalizeText(cells[vendingTypeIdx]) : '',
      franchiseeName: lookupFranchiseeName(cells[franchiseeIdIdx]),
      locationOpenTime: openTimeIdx >= 0 ? normalizeText(cells[openTimeIdx]) : '',
      locationCloseTime: closeTimeIdx >= 0 ? normalizeText(cells[closeTimeIdx]) : '',
      status,
      lat: normalizeNumber(cells[latIdx]),
      lon: normalizeNumber(cells[lonIdx]),
      totalCells,
      freeCells,
      dustPercent: Number.isFinite(dustPercent) ? dustPercent : null,
      isEmpty: Number.isFinite(dustPercent) && dustPercent === 0,
      isFull: Number.isFinite(dustPercent) && dustPercent === 100,
      offlineHoursReported: parseOfflineHours(cells[offlineHoursIdx]),
      offlineSince: offline.offlineSince,
      offlineHours: offline.offlineHours,
      isOfflineOver24h: offline.isOfflineOver24h,
      isHiddenInVendings: hiddenIdx >= 0 ? isTruthyHidden(cells[hiddenIdx]) : false
    };
  });
  if (!cache) return mappedRows;
  return rememberVendingsParseCache(cacheKey, mappedRows);
}


function machineVisibilityReason(row, nrpDisplayNumbers = null) {
  const nrpNumbers = normalizeNrpDisplayNumbers(nrpDisplayNumbers);
  if (row.isTransientNotResponding) return 'hidden: offline <24h without NRP';
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return 'hidden: invalid coordinates';
  if (isExcludedVendingType(row.vendingType)) return 'hidden: excluded vending type';
  if (isExcludedMachine(row)) return 'hidden: excluded machine prefix';
  if (isTaxiMachine(row)) return 'hidden: taxi';
  if (isStatsExcludedLocation(row)) return 'hidden: excluded location';
  if (isHiddenLocation(row.placeName) || row.isHiddenInVendings) return 'hidden: hidden location';
  if (shouldHideNotRespondingFromPolygonStats(row)) return nrpNumbers?.has(normalizeText(row.displayNumber)) ? 'visible on map: hidden from stats because NRP in DB' : 'visible on map: offline >24h without NRP';
  if (isAvailabilityExcludedLocation(row)) return 'included: excluded from availability';
  return 'included';
}

function polygonMachinePayload(row, nrpDisplayNumbers) {
  return {
    id: row.id || '',
    displayNumber: row.displayNumber,
    placeName: row.placeName,
    address: row.address,
    name: row.name,
    vendingType: row.vendingType,
    franchiseeName: row.franchiseeName,
    franchiseeId: row.franchiseeId,
    priority: row.priority,
    priorityLabel: row.priorityLabel,
    status: row.status,
    totalCells: Number.isFinite(row.totalCells) ? row.totalCells : null,
    freeCells: Number.isFinite(row.freeCells) ? row.freeCells : null,
    dustPercent: Number.isFinite(row.dustPercent) ? row.dustPercent : null,
    isEmpty: row.isEmpty,
    isFull: row.isFull,
    offlineSince: row.offlineSince,
    offlineHours: row.offlineHours,
    isOfflineOver24h: row.isOfflineOver24h,
    visibilityReason: machineVisibilityReason(row, nrpDisplayNumbers),
    lat: row.lat,
    lon: row.lon
  };
}

function buildPolygonStats({ polygon = '', dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR, city = '', includeMachines = true, now = new Date(), machinesLimit = 1000, nrpDisplayNumbers = null, includeTransientMachines = false, publicMapOnly = false, preparedTaskStats = null, wholeFranchise = false } = {}) {
  const sourceDataDir = dataDir;
  dataDir = resolveCityDataDir(dataDir, city);
  polygonsDir = resolveCityPolygonsDir(polygonsDir, dataDir, city);
  const resolvedCity = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  const vendings = pickVendingsFile(dataDir);
  if (!vendings || !fs.existsSync(vendings.fullPath)) throw new Error('Файл vendings*.csv не найден в /data');
  const selectedPolygon = readPolygon(polygon, polygonsDir);
  if (polygon && !selectedPolygon) throw new Error('Полигон не найден');
  const polygonNames = listPolygonFiles(polygonsDir);
  const allPolygons = publicMapOnly && wholeFranchise ? [] : publicMapOnly && selectedPolygon ? [selectedPolygon] : polygonNames.map((name) => readPolygon(name, polygonsDir)).filter(Boolean);
  const rows = applyNrpNotRespondingScope(getVendingsIndex(resolveVendingsDataDir(dataDir), { now }).rows, nrpDisplayNumbers, now);
  if (rows.length && !rows.some((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon))) {
    const error = new Error('В vending нет координат. Для статистики полигонов нужен источник координат по location_id.');
    error.status = 422;
    throw error;
  }
  const rowInStatsScope = (row) => {
    if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) return false;
    if (selectedPolygon) return pointInPolygonGeometry(row.lon, row.lat, selectedPolygon.geometry);
    if (!allPolygons.length) return true;
    return allPolygons.some((item) => pointInPolygonGeometry(row.lon, row.lat, item.geometry));
  };
  const selectedPolygonRows = publicMapOnly ? [] : rows.filter(rowInStatsScope);
  const notRespondingSources = notRespondingSourceStats(selectedPolygonRows, nrpDisplayNumbers);
  const nrpPolygonScope = publicMapOnly ? {} : nrpPolygonScopeStats(rows, allPolygons, selectedPolygon, nrpDisplayNumbers);
  const nrpInfo = nrpInfoStats(selectedPolygonRows, nrpDisplayNumbers);
  const excluded = { vendingType: 0, machinePrefix: 0, taxi: 0, statsLocation: 0, webArena: 0, notResponding: 0, hiddenLocation: 0, invalidCoordinates: 0, outsidePolygon: 0 };
  const availabilityMachines = [];
  const machines = [];
  const viewMachines = [];
  let totalMachinesCount = 0;
  const polygonBuckets = new Map(allPolygons.map((item) => [item.name, { polygon: item.name, sourceRows: [], availabilityMachines: [], machines: [], totalCount: 0 }]));
  const addToPolygonBucket = (row, { totalOnly = false, hideFromMachineStats = false } = {}) => {
    if (publicMapOnly) return;
    const matched = allPolygons.find((item) => pointInPolygonGeometry(row.lon, row.lat, item.geometry));
    if (!matched) return;
    const bucket = polygonBuckets.get(matched.name);
    bucket.sourceRows.push(row);
    if (totalOnly) { bucket.totalCount += 1; return; }
    if (shouldHideNotRespondingFromPolygonStats(row)) return;
    bucket.totalCount += 1;
    if (!isAvailabilityExcludedLocation(row)) bucket.availabilityMachines.push(row);
    if (!hideFromMachineStats) bucket.machines.push(row);
  };

  rows.forEach((row) => {
    if (!row.displayNumber) return;
    if (row.isTransientNotResponding && !includeTransientMachines) return;
    if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) { excluded.invalidCoordinates += 1; return; }
    if (!rowInStatsScope(row)) { excluded.outsidePolygon += 1; return; }
    if (isExcludedVendingType(row.vendingType)) { excluded.vendingType += 1; return; }
    if (isExcludedMachine(row)) { excluded.machinePrefix += 1; return; }
    if (isTaxiMachine(row)) { excluded.taxi += 1; return; }
    if (isStatsExcludedLocation(row)) {
      excluded.statsLocation += 1;
      totalMachinesCount += 1;
      addToPolygonBucket(row, { hideFromMachineStats: true });
      if (isAvailabilityExcludedLocation(row)) excluded.webArena += 1; else availabilityMachines.push(row);
      return;
    }
    if (isHiddenLocation(row.placeName) || row.isHiddenInVendings) { excluded.hiddenLocation += 1; return; }
    if (isNrpCommerceMachine(row)) {
      totalMachinesCount += 1;
      addToPolygonBucket(row, { totalOnly: true });
      return;
    }
    addToPolygonBucket(row);
    viewMachines.push(row);
    if (shouldHideNotRespondingFromPolygonStats(row)) { excluded.notResponding += 1; return; }
    totalMachinesCount += 1;
    if (isAvailabilityExcludedLocation(row)) excluded.webArena += 1; else availabilityMachines.push(row);
    machines.push(row);
  });

  if (publicMapOnly) return {
    city: resolvedCity, vendingsFile: vendings.name, selectedPolygon: selectedPolygon?.name || '',
    stats: { excluded, total: viewMachines.length },
    machines: viewMachines.map(row => polygonMachinePayload(row, nrpDisplayNumbers))
  };

  const total = totalMachinesCount;
  const availabilityTotal = availabilityMachines.length;
  const online = availabilityMachines.filter((row) => row.status === 'ok').length;
  const notResponding = availabilityMachines.filter((row) => row.status === 'not_responding').length;
  const empty = machines.filter((row) => row.isEmpty).length;
  const full = machines.filter((row) => row.isFull).length;
  const hasSelectedPolygon = Boolean(selectedPolygon);
  const configuredLimit = Number(machinesLimit);
  const machineListLimit = hasSelectedPolygon || configuredLimit <= 0 ? viewMachines.length : configuredLimit;
  const responseMachines = viewMachines.slice(0, machineListLimit);
  let tasksByPolygon = {};
  let taskStatsTotals = null;
  try {
    const taskStats = preparedTaskStats || buildTasksPolygonStats({ dataDir: sourceDataDir, polygonsDir, city: resolvedCity, now });
    tasksByPolygon = taskStats.byPolygon || {};
    taskStatsTotals = taskStats;
  } catch (error) {
    taskStatsTotals = { error: error.message, byPolygon: {}, totals: { openTasks: 0, averageAgeDays: 0, minAgeDays: 0, maxAgeDays: 0, totalAgeDays: 0 }, source: { totalOpenTasks: 0, missingVendings: 0, outsidePolygons: 0 } };
  }

  const emptyTaskStats = { openTasks: 0, averageAgeDays: 0, minAgeDays: 0, maxAgeDays: 0, totalAgeDays: 0 };
  const polygonBreakdown = Array.from(polygonBuckets.values()).map((bucket) => {
    const bucketTotal = bucket.totalCount;
    const bucketAvailabilityTotal = bucket.availabilityMachines.length;
    const bucketOnline = bucket.availabilityMachines.filter((row) => row.status === 'ok').length;
    const bucketNotResponding = bucket.availabilityMachines.filter((row) => row.status === 'not_responding').length;
    const bucketEmpty = bucket.machines.filter((row) => row.isEmpty).length;
    const bucketFull = bucket.machines.filter((row) => row.isFull).length;
    return {
      polygon: bucket.polygon,
      label: bucket.polygon,
      stats: {
        total: bucketTotal,
        online: bucketOnline,
        notResponding: bucketNotResponding,
        availabilityTotal: bucketAvailabilityTotal,
        availabilityPercent: percent(bucketOnline, bucketAvailabilityTotal),
        empty: bucketEmpty,
        emptyPercent: percent(bucketEmpty, bucketTotal),
        full: bucketFull,
        fullPercent: percent(bucketFull, bucketTotal),
        critical: bucketEmpty + bucketFull + bucketNotResponding,
        notRespondingSources: notRespondingSourceStats(bucket.sourceRows, nrpDisplayNumbers),
        tasks: tasksByPolygon[bucket.polygon] || emptyTaskStats
      }
    };
  }).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'));

  const selectedTaskStats = { ...(selectedPolygon ? (tasksByPolygon[selectedPolygon.name] || emptyTaskStats) : (taskStatsTotals?.totals || emptyTaskStats)), ...(taskStatsTotals?.error ? { error: 'Статистика задач временно недоступна' } : {}) };

  const result = {
    city: resolvedCity,
    cityCode: polygonStatsCityCode(resolvedCity),
    vendingsFile: vendings.name,
    selectedPolygon: selectedPolygon?.name || '',
    polygons: polygonNames,
    polygonBreakdown,
    mapPolygons: (selectedPolygon ? [selectedPolygon] : allPolygons).map((item) => ({ name: item.name, geometry: item.geometry })),
    generatedAt: new Date().toISOString(),
    listLimit: {
      applied: !hasSelectedPolygon && viewMachines.length > machineListLimit,
      limit: machineListLimit,
      returned: responseMachines.length,
      total: viewMachines.length
    },
    stats: {
      total,
      online,
      notResponding,
      availabilityTotal,
      availabilityPercent: percent(online, availabilityTotal),
      empty,
      emptyPercent: percent(empty, total),
      full,
      fullPercent: percent(full, total),
      excluded,
      notRespondingSources,
      nrpPolygonScope,
      nrpInfo,
      taskStats: selectedTaskStats,
      taskStatsSource: taskStatsTotals?.source || {}
    }
  };
  if (!includeMachines) return result;
  result.machines = responseMachines.map(row => polygonMachinePayload(row, nrpDisplayNumbers));
  return result;
}




function excludedMachineEntries({ rows = [], selectedPolygon = null } = {}) {
  const entries = [];
  const inSelectedPolygon = (row) => !selectedPolygon || (Number.isFinite(row.lat) && Number.isFinite(row.lon) && pointInPolygonGeometry(row.lon, row.lat, selectedPolygon.geometry));
  rows.forEach((row) => {
    if (!row.displayNumber) return;
    if (row.isTransientNotResponding) return;
    if (!inSelectedPolygon(row)) return;
    if (isExcludedVendingType(row.vendingType)) { entries.push({ reason: 'VendingType', row }); return; }
    if (isExcludedMachine(row)) { entries.push({ reason: EXCLUDED_MACHINE_PREFIX_LABEL, row }); return; }
    if (isTaxiMachine(row)) { entries.push({ reason: 'Такси', row }); return; }
    if (isStatsExcludedLocation(row)) { entries.push({ reason: 'Исключенная локация', row }); return; }
    if (isHiddenLocation(row.placeName) || row.isHiddenInVendings) { entries.push({ reason: isHiddenLocation(row.placeName) ? '@' : 'Hidden=true', row }); return; }
    const reasons = [];
    if (isAvailabilityExcludedLocation(row)) reasons.push('ВЭБ Арена из доступности');
    if (shouldHideNotRespondingFromPolygonStats(row)) reasons.push('not_responding');
    if (reasons.length) entries.push({ reason: reasons.join(' + '), row });
  });
  return entries;
}

function buildExcludedMachinesExport({ polygon = '', dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR, city = '', now = new Date(), nrpDisplayNumbers = null } = {}) {
  dataDir = resolveCityDataDir(dataDir, city);
  polygonsDir = resolveCityPolygonsDir(polygonsDir, dataDir, city);
  const resolvedCity = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  const vendings = pickVendingsFile(dataDir);
  if (!vendings || !fs.existsSync(vendings.fullPath)) throw new Error('Файл vendings*.csv не найден в /data');
  const selectedPolygon = readPolygon(polygon, polygonsDir);
  if (polygon && !selectedPolygon) throw new Error('Полигон не найден');
  const parsed = parseCsvFile(vendings.fullPath, { headers: true });
  const sourceRows = applyNrpNotRespondingScope(parseVendingsForPolygonStats(vendings.fullPath, { now, includeRawValues: true, cache: false, franchiseeId: resolvedCity }), nrpDisplayNumbers, now);
  const entries = excludedMachineEntries({ rows: sourceRows, selectedPolygon });
  const extraHeaders = ['nrpInDb', 'offlineDurationHours', 'availabilityImpact', 'publicMapVisibility'];
  const headers = ['applied_city_scope', 'applied_city_filter', 'excluded_reason', ...extraHeaders, ...parsed.headers];
  const nrpNumbers = normalizeNrpDisplayNumbers(nrpDisplayNumbers);
  const extraValues = (entry) => {
    const row = entry.row;
    const nrpInDb = nrpNumbers?.has(normalizeText(row.displayNumber)) ? 'yes' : 'no';
    const offlineDurationHours = row.offlineHours ?? '';
    const availabilityImpact = isAvailabilityExcludedLocation(row) || shouldHideNotRespondingFromPolygonStats(row) ? 'excluded' : 'included';
    const publicMapVisibility = row.status === 'not_responding' && row.isOfflineOver24h && nrpInDb === 'no' ? 'visible' : 'hidden';
    return [nrpInDb, offlineDurationHours, availabilityImpact, publicMapVisibility];
  };
  const csvRows = [headers, ...entries.map((entry) => [resolvedCity, resolvedCity, entry.reason, ...extraValues(entry), ...entry.row.rawValues])];
  return {
    city: resolvedCity,
    vendingsFile: vendings.name,
    selectedPolygon: selectedPolygon?.name || '',
    count: entries.length,
    headers,
    rows: entries.map((entry) => ({ reason: entry.reason, extraValues: extraValues(entry), values: entry.row.rawValues })),
    csv: csvRows.map((row) => row.map((cell) => csvEscape(cell, ';')).join(';')).join('\n')
  };
}

function buildHiddenMachinesExport(options = {}) {
  const exportData = buildExcludedMachinesExport(options);
  const header = exportData.headers;
  const reasonIndex = header.indexOf('excluded_reason');
  const hiddenRows = exportData.rows.filter((entry) => entry.reason === '@' || entry.reason === 'Hidden=true');
  const csvRows = [header, ...hiddenRows.map((entry) => {
    const row = [exportData.city, exportData.city, entry.reason, ...(entry.extraValues || []), ...entry.values];
    if (reasonIndex >= 0) row[reasonIndex] = entry.reason;
    return row;
  })];
  return { ...exportData, count: hiddenRows.length, rows: hiddenRows, csv: csvRows.map((row) => row.map((cell) => csvEscape(cell, ';')).join(';')).join('\n') };
}


function monthKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
}

function previousMonthKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  return monthKey(new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() - 1, 1)));
}

function monthBounds(month = '') {
  const match = String(month || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) throw new Error('Месяц должен быть в формате YYYY-MM');
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function averageStats(statsList) {
  const rows = (statsList || []).map(cloneStatsOnly);
  const count = rows.length;
  if (!count) return cloneStatsOnly({});
  const averageNumber = (key, roundInteger = false) => {
    const value = rows.reduce((sum, stats) => sum + Number(stats[key] || 0), 0) / count;
    return roundInteger ? Math.round(value) : Number(value.toFixed(2));
  };
  const excludedKeys = ['vendingType', 'machinePrefix', 'taxi', 'webArena', 'notResponding', 'hiddenLocation', 'invalidCoordinates', 'outsidePolygon'];
  const excluded = {};
  excludedKeys.forEach((key) => {
    excluded[key] = Math.round(rows.reduce((sum, stats) => sum + Number(stats.excluded?.[key] || 0), 0) / count);
  });
  return {
    total: averageNumber('total', true),
    online: averageNumber('online', true),
    notResponding: averageNumber('notResponding', true),
    availabilityTotal: averageNumber('availabilityTotal', true),
    availabilityPercent: averageNumber('availabilityPercent'),
    empty: averageNumber('empty', true),
    emptyPercent: averageNumber('emptyPercent'),
    full: averageNumber('full', true),
    fullPercent: averageNumber('fullPercent'),
    excluded
  };
}

function buildMonthlyAverageFromRows(rows, month, generatedAt = new Date()) {
  const groups = new Map();
  rows.forEach((row) => {
    const polygon = String(row.polygon || '');
    if (!groups.has(polygon)) groups.set(polygon, { polygon, label: row.label || polygon || 'Все полигоны', stats: [] });
    groups.get(polygon).stats.push(row.stats);
  });
  return {
    month,
    generatedAt: (generatedAt instanceof Date ? generatedAt : new Date(generatedAt)).toISOString(),
    polygons: Array.from(groups.values())
      .sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'))
      .map((group) => ({ polygon: group.polygon, label: group.label, sampleCount: group.stats.length, stats: averageStats(group.stats) }))
  };
}

function readPolygonStatsMonthlyAverages(monthlyPath = DEFAULT_MONTHLY_AVERAGES_PATH) {
  if (!fs.existsSync(monthlyPath)) return { version: 1, updatedAt: null, averages: [] };
  const raw = fs.readFileSync(monthlyPath, 'utf8');
  const parsed = raw ? JSON.parse(raw) : {};
  return { version: 1, updatedAt: parsed.updatedAt || null, averages: Array.isArray(parsed.averages) ? parsed.averages : [] };
}

function writePolygonStatsMonthlyAverages(data, monthlyPath = DEFAULT_MONTHLY_AVERAGES_PATH) {
  fs.mkdirSync(path.dirname(monthlyPath), { recursive: true });
  const normalized = { version: 1, updatedAt: new Date().toISOString(), averages: Array.isArray(data.averages) ? data.averages : [] };
  normalized.averages.sort((a, b) => String(a.month || '').localeCompare(String(b.month || '')));
  const tmpPath = `${monthlyPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(normalized, null, 2)}\n`);
  fs.renameSync(tmpPath, monthlyPath);
  return normalized;
}

function buildPolygonStatsMonthlyAverageFromJson({ month = '', historyPath = DEFAULT_HISTORY_PATH, dataDir = DEFAULT_DATA_DIR, city = '', generatedAt = new Date() } = {}) {
  historyPath = resolveCityJsonPath(historyPath, dataDir, city);
  const targetMonth = month || previousMonthKey(generatedAt);
  const { start, end } = monthBounds(targetMonth);
  const history = readPolygonStatsHistory(historyPath);
  const rows = [];
  history.snapshots.forEach((snapshot) => {
    if (String(snapshot.snapshotDate || '') < start || String(snapshot.snapshotDate || '') >= end) return;
    (snapshot.polygons || []).forEach((item) => rows.push({ polygon: item.polygon || '', label: item.label || item.polygon || 'Все полигоны', stats: item.stats }));
  });
  const average = buildMonthlyAverageFromRows(rows, targetMonth, generatedAt);
  average.city = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  average.cityCode = polygonStatsCityCode(average.city);
  return average;
}

function recordPolygonStatsMonthlyAverage(options = {}) {
  const monthlyPath = resolveCityJsonPath(options.monthlyPath || DEFAULT_MONTHLY_AVERAGES_PATH, options.dataDir || DEFAULT_DATA_DIR, options.city || '');
  const average = options.average || buildPolygonStatsMonthlyAverageFromJson(options);
  const data = readPolygonStatsMonthlyAverages(monthlyPath);
  const next = data.averages.filter((item) => item.month !== average.month);
  next.push(average);
  const saved = writePolygonStatsMonthlyAverages({ ...data, averages: next }, monthlyPath);
  return { average, monthlyAverages: saved };
}

function buildPolygonStatsMonthlyAverageView({ polygon = '', month = '', monthlyPath = DEFAULT_MONTHLY_AVERAGES_PATH, dataDir = DEFAULT_DATA_DIR, city = '' } = {}) {
  monthlyPath = resolveCityJsonPath(monthlyPath, dataDir, city);
  const data = readPolygonStatsMonthlyAverages(monthlyPath);
  const matches = data.averages
    .filter((item) => !month || item.month === month)
    .sort((a, b) => String(a.month || '').localeCompare(String(b.month || '')));
  const latest = matches.at(-1);
  if (!latest) return { updatedAt: data.updatedAt, month: month || '', average: null, storage: 'json' };
  const row = (latest.polygons || []).find((item) => String(item.polygon || '') === String(polygon || '')) || null;
  return { updatedAt: data.updatedAt, month: latest.month, generatedAt: latest.generatedAt, average: row, storage: 'json' };
}

function dateKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  return value.toISOString().slice(0, 10);
}

function cloneStatsOnly(stats) {
  const source = stats || {};
  const excluded = source.excluded || {};
  return {
    total: Number(source.total || 0),
    online: Number(source.online || 0),
    notResponding: Number(source.notResponding || 0),
    availabilityTotal: Number(source.availabilityTotal || 0),
    availabilityPercent: Number(source.availabilityPercent || 0),
    empty: Number(source.empty || 0),
    emptyPercent: Number(source.emptyPercent || 0),
    full: Number(source.full || 0),
    fullPercent: Number(source.fullPercent || 0),
    excluded: {
      vendingType: Number(excluded.vendingType || 0),
      machinePrefix: Number(excluded.machinePrefix || 0),
      taxi: Number(excluded.taxi || 0),
      webArena: Number(excluded.webArena || 0),
      notResponding: Number(excluded.notResponding || 0),
      hiddenLocation: Number(excluded.hiddenLocation || 0),
      invalidCoordinates: Number(excluded.invalidCoordinates || 0),
      outsidePolygon: Number(excluded.outsidePolygon || 0)
    }
  };
}

function buildPolygonStatsSnapshot({ dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR, city = '', capturedAt = new Date() } = {}) {
  dataDir = resolveCityDataDir(dataDir, city);
  polygonsDir = resolveCityPolygonsDir(polygonsDir, dataDir, city);
  const resolvedCity = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  const captureDate = capturedAt instanceof Date ? capturedAt : new Date(capturedAt);
  const polygonFiles = listPolygonFiles(polygonsDir);
  const aggregate = buildPolygonStats({ dataDir, polygonsDir, city: resolvedCity, includeMachines: false });
  const polygons = [{ polygon: '', label: 'Все полигоны', stats: cloneStatsOnly(aggregate.stats) }];
  polygonFiles.forEach((polygon) => {
    const data = buildPolygonStats({ polygon, dataDir, polygonsDir, city: resolvedCity, includeMachines: false });
    polygons.push({ polygon, label: polygon, stats: cloneStatsOnly(data.stats) });
  });
  return {
    city: resolvedCity,
    cityCode: polygonStatsCityCode(resolvedCity),
    snapshotDate: dateKey(captureDate),
    capturedAt: captureDate.toISOString(),
    vendingsFile: aggregate.vendingsFile,
    polygons
  };
}

function readPolygonStatsHistory(historyPath = DEFAULT_HISTORY_PATH) {
  if (!fs.existsSync(historyPath)) return { version: 1, updatedAt: null, snapshots: [] };
  const raw = fs.readFileSync(historyPath, 'utf8');
  const parsed = raw ? JSON.parse(raw) : {};
  const snapshots = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];
  snapshots.sort((a, b) => String(a.snapshotDate || '').localeCompare(String(b.snapshotDate || '')));
  return { version: 1, updatedAt: parsed.updatedAt || null, snapshots };
}

function writePolygonStatsHistory(history, historyPath = DEFAULT_HISTORY_PATH) {
  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  const normalized = {
    version: 1,
    updatedAt: new Date().toISOString(),
    snapshots: Array.isArray(history.snapshots) ? history.snapshots : []
  };
  normalized.snapshots.sort((a, b) => String(a.snapshotDate || '').localeCompare(String(b.snapshotDate || '')));
  const tmpPath = `${historyPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(normalized, null, 2)}\n`);
  fs.renameSync(tmpPath, historyPath);
  return normalized;
}

function recordPolygonStatsSnapshot(options = {}) {
  const historyPath = resolveCityJsonPath(options.historyPath || DEFAULT_HISTORY_PATH, options.dataDir || DEFAULT_DATA_DIR, options.city || '');
  const snapshot = options.snapshot || buildPolygonStatsSnapshot(options);
  const history = readPolygonStatsHistory(historyPath);
  const nextSnapshots = history.snapshots.filter((item) => item.snapshotDate !== snapshot.snapshotDate);
  nextSnapshots.push(snapshot);
  const saved = writePolygonStatsHistory({ ...history, snapshots: nextSnapshots }, historyPath);
  return { snapshot, history: saved };
}

function buildPolygonStatsHistoryView({ polygon = '', historyPath = DEFAULT_HISTORY_PATH, dataDir = DEFAULT_DATA_DIR, city = '', limit = 30 } = {}) {
  historyPath = resolveCityJsonPath(historyPath, dataDir, city);
  const history = readPolygonStatsHistory(historyPath);
  const rows = [];
  history.snapshots.forEach((snapshot) => {
    const item = (snapshot.polygons || []).find((entry) => String(entry.polygon || '') === String(polygon || ''));
    if (!item) return;
    rows.push({
      snapshotDate: snapshot.snapshotDate,
      capturedAt: snapshot.capturedAt,
      vendingsFile: snapshot.vendingsFile,
      polygon: item.polygon || '',
      label: item.label || item.polygon || 'Все полигоны',
      stats: cloneStatsOnly(item.stats)
    });
  });
  rows.sort((a, b) => String(a.snapshotDate || '').localeCompare(String(b.snapshotDate || '')));
  const safeLimit = Math.max(1, Math.min(365, Number(limit) || 30));
  return { updatedAt: history.updatedAt, history: rows.slice(-safeLimit) };
}


async function ensurePolygonStatsSnapshotsTable(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS polygon_stats_snapshots (
    id INT AUTO_INCREMENT PRIMARY KEY,
    snapshot_date VARCHAR(10) NOT NULL,
    polygon VARCHAR(255) NOT NULL DEFAULT '',
    label VARCHAR(255) NOT NULL DEFAULT '',
    captured_at VARCHAR(64) NOT NULL,
    vendings_file VARCHAR(255) NOT NULL DEFAULT '',
    stats_json JSON NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    city VARCHAR(255) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7',
    UNIQUE KEY uniq_polygon_stats_snapshot_city (city, snapshot_date, polygon),
    INDEX idx_polygon_stats_city_polygon_date (city, polygon, snapshot_date)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  const [cityColumns] = await pool.query("SHOW COLUMNS FROM polygon_stats_snapshots LIKE 'city'");
  if (!cityColumns.length) await pool.query("ALTER TABLE polygon_stats_snapshots ADD COLUMN city VARCHAR(255) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7' AFTER id");
}

async function writePolygonStatsSnapshotToDb(snapshot) {
  const pool = await getPool();
  if (!pool) return false;
  await ensurePolygonStatsSnapshotsTable(pool);
  const rows = Array.isArray(snapshot.polygons) ? snapshot.polygons : [];
  for (const item of rows) {
    await pool.query(`INSERT INTO polygon_stats_snapshots
      (city, snapshot_date, polygon, label, captured_at, vendings_file, stats_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        label = VALUES(label),
        captured_at = VALUES(captured_at),
        vendings_file = VALUES(vendings_file),
        stats_json = VALUES(stats_json)`, [
      snapshot.city || '76663cd1-710b-490f-aabc-997660fee3f7',
      snapshot.snapshotDate,
      item.polygon || '',
      item.label || item.polygon || 'Все полигоны',
      snapshot.capturedAt,
      snapshot.vendingsFile || '',
      JSON.stringify(cloneStatsOnly(item.stats))
    ]);
  }
  return true;
}

async function readPolygonStatsHistoryFromDb({ polygon = '', city = '', limit = 30 } = {}) {
  const pool = await getPool();
  if (!pool) return null;
  await ensurePolygonStatsSnapshotsTable(pool);
  const safeLimit = Math.max(1, Math.min(365, Number(limit) || 30));
  const [rows] = await pool.query(`SELECT snapshot_date, polygon, label, captured_at, vendings_file, stats_json
    FROM polygon_stats_snapshots
    WHERE city = ? AND polygon = ?
    ORDER BY snapshot_date DESC
    LIMIT ?`, [resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7'), String(polygon || ''), safeLimit]);
  const history = rows.reverse().map((row) => ({
    snapshotDate: row.snapshot_date,
    capturedAt: row.captured_at,
    vendingsFile: row.vendings_file,
    polygon: row.polygon || '',
    label: row.label || row.polygon || 'Все полигоны',
    stats: cloneStatsOnly(typeof row.stats_json === 'string' ? JSON.parse(row.stats_json) : row.stats_json)
  }));
  return { updatedAt: history.at(-1)?.capturedAt || null, history, storage: 'db' };
}

function polygonFileOperation(method, options) {
  return require('./backgroundQueue').runBackground(path.join(__dirname, 'polygonFileWorker.js'), { method, options });
}

async function recordPolygonStatsSnapshotAsync(options = {}) {
  const result = await polygonFileOperation('recordPolygonStatsSnapshot', options);
  try {
    const dbSaved = await writePolygonStatsSnapshotToDb(result.snapshot);
    return { ...result, storage: dbSaved ? 'db+json' : 'json' };
  } catch (error) {
    console.error('Polygon stats DB snapshot write failed:', error.message);
    return { ...result, storage: 'json', dbError: error.message };
  }
}

async function buildPolygonStatsHistoryViewAsync(options = {}) {
  try {
    const dbHistory = await readPolygonStatsHistoryFromDb(options);
    if (dbHistory) return dbHistory;
  } catch (error) {
    console.error('Polygon stats DB history read failed:', error.message);
  }
  return { ...await polygonFileOperation('buildPolygonStatsHistoryView', options), storage: 'json' };
}


async function ensurePolygonStatsMonthlyAveragesTable(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS polygon_stats_monthly_averages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    month_key VARCHAR(7) NOT NULL,
    polygon VARCHAR(255) NOT NULL DEFAULT '',
    label VARCHAR(255) NOT NULL DEFAULT '',
    generated_at VARCHAR(64) NOT NULL,
    sample_count INT NOT NULL DEFAULT 0,
    stats_json JSON NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    city VARCHAR(255) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7',
    UNIQUE KEY uniq_polygon_stats_monthly_average_city (city, month_key, polygon),
    INDEX idx_polygon_stats_monthly_city_polygon (city, polygon, month_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  const [cityColumns] = await pool.query("SHOW COLUMNS FROM polygon_stats_monthly_averages LIKE 'city'");
  if (!cityColumns.length) await pool.query("ALTER TABLE polygon_stats_monthly_averages ADD COLUMN city VARCHAR(255) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7' AFTER id");
}

async function buildPolygonStatsMonthlyAverageFromDb({ month = '', city = '', generatedAt = new Date() } = {}) {
  const pool = await getPool();
  if (!pool) return null;
  await ensurePolygonStatsSnapshotsTable(pool);
  const targetMonth = month || previousMonthKey(generatedAt);
  const { start, end } = monthBounds(targetMonth);
  const [rows] = await pool.query(`SELECT polygon, label, stats_json
    FROM polygon_stats_snapshots
    WHERE city = ? AND snapshot_date >= ? AND snapshot_date < ?
    ORDER BY snapshot_date ASC, polygon ASC`, [resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7'), start, end]);
  const normalizedRows = rows.map((row) => ({
    polygon: row.polygon || '',
    label: row.label || row.polygon || 'Все полигоны',
    stats: typeof row.stats_json === 'string' ? JSON.parse(row.stats_json) : row.stats_json
  }));
  const average = buildMonthlyAverageFromRows(normalizedRows, targetMonth, generatedAt);
  average.city = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  average.cityCode = polygonStatsCityCode(average.city);
  return average;
}

async function writePolygonStatsMonthlyAverageToDb(average) {
  const pool = await getPool();
  if (!pool) return false;
  await ensurePolygonStatsMonthlyAveragesTable(pool);
  const rows = Array.isArray(average.polygons) ? average.polygons : [];
  for (const item of rows) {
    await pool.query(`INSERT INTO polygon_stats_monthly_averages
      (city, month_key, polygon, label, generated_at, sample_count, stats_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        label = VALUES(label),
        generated_at = VALUES(generated_at),
        sample_count = VALUES(sample_count),
        stats_json = VALUES(stats_json)`, [
      average.city || '76663cd1-710b-490f-aabc-997660fee3f7',
      average.month,
      item.polygon || '',
      item.label || item.polygon || 'Все полигоны',
      average.generatedAt,
      Number(item.sampleCount || 0),
      JSON.stringify(cloneStatsOnly(item.stats))
    ]);
  }
  return true;
}

async function readPolygonStatsMonthlyAverageFromDb({ polygon = '', month = '', city = '' } = {}) {
  const pool = await getPool();
  if (!pool) return null;
  await ensurePolygonStatsMonthlyAveragesTable(pool);
  const params = [resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7'), String(polygon || '')];
  let where = 'city = ? AND polygon = ?';
  if (month) { where += ' AND month_key = ?'; params.push(month); }
  const [rows] = await pool.query(`SELECT month_key, polygon, label, generated_at, sample_count, stats_json
    FROM polygon_stats_monthly_averages
    WHERE ${where}
    ORDER BY month_key DESC
    LIMIT 1`, params);
  const row = rows[0];
  if (!row) return { month: month || '', average: null, storage: 'db' };
  return {
    month: row.month_key,
    generatedAt: row.generated_at,
    average: {
      polygon: row.polygon || '',
      label: row.label || row.polygon || 'Все полигоны',
      sampleCount: Number(row.sample_count || 0),
      stats: cloneStatsOnly(typeof row.stats_json === 'string' ? JSON.parse(row.stats_json) : row.stats_json)
    },
    storage: 'db'
  };
}

async function recordPolygonStatsMonthlyAverageAsync(options = {}) {
  let result = null;
  try {
    const dbAverage = await buildPolygonStatsMonthlyAverageFromDb(options);
    if (dbAverage) {
      await writePolygonStatsMonthlyAverageToDb(dbAverage);
      result = await polygonFileOperation('recordPolygonStatsMonthlyAverage', { ...options, average: dbAverage });
      return { ...result, storage: 'db+json' };
    }
  } catch (error) {
    console.error('Polygon stats DB monthly average failed:', error.message);
  }
  result = await polygonFileOperation('recordPolygonStatsMonthlyAverage', options);
  return { ...result, storage: 'json' };
}

async function buildPolygonStatsMonthlyAverageViewAsync(options = {}) {
  try {
    const dbAverage = await readPolygonStatsMonthlyAverageFromDb(options);
    if (dbAverage) return dbAverage;
  } catch (error) {
    console.error('Polygon stats DB monthly average read failed:', error.message);
  }
  return polygonFileOperation('buildPolygonStatsMonthlyAverageView', options);
}

module.exports = {
  EXCLUDED_MACHINE_PREFIXES,
  EXCLUDED_MACHINE_PREFIX_LABEL,
  EXCLUDED_VENDING_TYPES,
  EXCLUDED_TAXI_KEYWORDS,
  EXCLUDED_AVAILABILITY_KEYWORDS,
  buildPolygonStats,
  buildHiddenMachinesExport,
  buildExcludedMachinesExport,
  buildPolygonStatsSnapshot,
  buildPolygonStatsHistoryView,
  recordPolygonStatsSnapshot,
  recordPolygonStatsSnapshotAsync,
  buildPolygonStatsHistoryViewAsync,
  buildPolygonStatsMonthlyAverageFromJson,
  buildPolygonStatsMonthlyAverageView,
  buildPolygonStatsMonthlyAverageViewAsync,
  recordPolygonStatsMonthlyAverage,
  recordPolygonStatsMonthlyAverageAsync,
  readPolygonStatsHistory,
  readPolygonStatsHistoryFromDb,
  writePolygonStatsSnapshotToDb,
  writePolygonStatsMonthlyAverageToDb,
  readPolygonStatsMonthlyAverageFromDb,

  parseVendingsForPolygonStats,
  prewarmPolygonStatsVendingsCache,
  resolveVendingsDataDir,
  applyNrpNotRespondingScope,
  notRespondingSourceStats,
  nrpInfoStats,
  offlineInfo,
  polygonStatsCityCode,
  resolveCityDataDir,
  resolveCityPolygonsDir,
  listPolygonFiles: (polygonsDir = DEFAULT_POLYGONS_DIR, dataDir = DEFAULT_DATA_DIR, city = '') => listPolygonFiles(resolveCityPolygonsDir(polygonsDir, dataDir, city))
};

