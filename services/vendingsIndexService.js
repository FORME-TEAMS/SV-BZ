const { normalizePriority, priorityLabel } = require('./vendingPriority');
const { franchiseeName, resolveFranchiseeId, franchiseeIdForDataDir } = require('./franchiseDirectory');
const fs = require('fs');
const path = require('path');
const { parseCsvFile } = require('./csvService');
const { pickLatestVendingsFile, describeVendingsSource } = require('./vendingsFileService');

const indexCache = new Map();
const sourceIndexes = new Map();

function normalizeText(value) {
  return String(value || '').trim();
}

function normalizeNumber(value) {
  const raw = String(value ?? '').trim().replace(',', '.');
  if (!raw) return Number.NaN;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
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
  return Number((((Math.max(0, totalCells - freeCells) / totalCells) * 100)).toFixed(2));
}

function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase().replace(/_/g, ''));
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}

function parseDateMs(value) {
  const text = normalizeText(value);
  if (!text) return Number.NaN;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseDisconnections(value) {
  const text = normalizeText(value);
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    return [];
  }
}

function currentDisconnectionMs(value) {
  const openEvents = parseDisconnections(value)
    .filter((item) => item && item.disconnection_time && !item.connection_time)
    .map((item) => parseDateMs(item.disconnection_time))
    .filter(Number.isFinite);
  return openEvents.length ? Math.max(...openEvents) : Number.NaN;
}

function offlineInfo(status, disconnectionsValue, now = new Date(), explicitOfflineSince = '') {
  if (normalizeText(status).toLowerCase() !== 'not_responding') return { offlineSince: '', offlineHours: null, isOfflineOver24h: false };
  const explicitMs = parseDateMs(explicitOfflineSince);
  const sinceMs = Number.isFinite(explicitMs) ? explicitMs : currentDisconnectionMs(disconnectionsValue);
  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  if (!Number.isFinite(sinceMs) || !Number.isFinite(nowMs) || nowMs < sinceMs) return { offlineSince: '', offlineHours: null, isOfflineOver24h: false };
  const offlineHours = Math.round(((nowMs - sinceMs) / (60 * 60 * 1000)) * 10) / 10;
  return { offlineSince: new Date(sinceMs).toISOString(), offlineHours, isOfflineOver24h: offlineHours > 24 };
}

function isTruthyHidden(value) {
  return /^(true|1|yes|да)$/i.test(normalizeText(value));
}

function sourceCacheKey(filePath) {
  const stat = fs.statSync(filePath);
  return JSON.stringify({ filePath: path.resolve(filePath), size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs });
}

function mapVendingsRows(parsed, { now = new Date() } = {}) {
  const headers = parsed.headers || [];
  const franchiseeIdIdx = findHeaderIndex(headers, [/^franchiseeid$/], -1);
  const idIdx = findHeaderIndex(headers, [/^id$/], -1);
  const locationIdIdx = findHeaderIndex(headers, [/^locationid$/], -1);
  const deletedAtIdx = findHeaderIndex(headers, [/^deletedat$/], -1);
  const priorityIdx = findHeaderIndex(headers, [/^(?:priority|priorities|priorityname|vendingpriority|locationpriority)$/, /приоритет/], -1);
  const offlineSinceIdx = findHeaderIndex(headers, [/^offlinesince$/, /^disconnectedat$/, /^lastdisconnection(?:time|at)?$/, /^disconnectiontime$/], -1);
  const rows = parsed.rows || [];
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], -1);
  const placeIdx = findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], -1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const vendingTypeIdx = findHeaderIndex(headers, [/^vendingtype$/, /vending_type/, /тип.*вендинг/, /тип.*аппарат/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], -1);
  const latIdx = findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], -1);
  const lonIdx = findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], -1);
  const totalIdx = findHeaderIndex(headers, [/^cellstotal$/, /cells total/, /всего.*ячеек/, /total.*cell/], -1);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], -1);
  const dustIdx = findHeaderIndex(headers, [/запыл/, /dust/, /fill.*percent/, /filled.*percent/, /occupancy.*percent/, /процент.*заполн/], -1);
  const disconnectionsIdx = findHeaderIndex(headers, [/^disconnections$/, /отключ/, /disconnect/], -1);
  const openTimeIdx = findHeaderIndex(headers, [/locationopentime/, /open.*time/, /время.*откры/, /открыт.*с/], -1);
  const closeTimeIdx = findHeaderIndex(headers, [/locationclosetime/, /close.*time/, /время.*закры/, /закрыт.*в|до/], -1);
  const hiddenIdx = findHeaderIndex(headers, [/^hidden$/, /скрыт/], -1);

  return rows.map((row) => {
    const cells = row.values || [];
    const totalCells = normalizeNumber(cells[totalIdx]);
    const freeCells = normalizeNumber(cells[freeIdx]);
    const status = normalizeText(cells[statusIdx]).toLowerCase();
    const offline = offlineInfo(status, disconnectionsIdx >= 0 ? cells[disconnectionsIdx] : '', now, cells[offlineSinceIdx]);
    const dustPercent = calculateDustPercent(totalCells, freeCells, dustIdx >= 0 ? cells[dustIdx] : '');
    const displayNumber = normalizeText(cells[displayIdx]);
    return {
      key: displayNumber.toLowerCase(),
      rawText: [cells[displayIdx], cells[placeIdx], cells[addressIdx], cells[nameIdx], cells[vendingTypeIdx]].map(normalizeText).filter(Boolean).join(' '),
      displayNumber,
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
      franchiseeName: franchiseeName(cells[franchiseeIdIdx]),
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
      offlineSince: offline.offlineSince,
      offlineHours: offline.offlineHours,
      isOfflineOver24h: offline.isOfflineOver24h,
      isHiddenInVendings: hiddenIdx >= 0 ? isTruthyHidden(cells[hiddenIdx]) : false
    };
  });
}

function buildVendingsIndexFromFile(filePath, options = {}) {
  const startedAt = process.hrtime.bigint();
  const stat = fs.statSync(filePath);
  const parsed = parseCsvFile(filePath, { headers: true });
  const rows = mapVendingsRows(parsed, options);
  const byDisplayNumber = new Map();
  rows.forEach((row) => { if (row.key && !byDisplayNumber.has(row.key)) byDisplayNumber.set(row.key, row); });
  return {
    source: { file: path.basename(filePath), fullPath: filePath, mtimeMs: stat.mtimeMs, size: stat.size },
    rows,
    byDisplayNumber,
    metadata: {
      sourceFile: path.basename(filePath),
      sourcePath: filePath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      hasFranchiseeIdColumn: parsed.headers.some((header) => String(header).toLowerCase().replace(/_/g, '') === 'franchiseeid'),
      rows: rows.length,
      indexedRows: byDisplayNumber.size,
      indexedAt: new Date().toISOString(),
      durationMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6)
    }
  };
}

function getVendingsIndex(dataDir, options = {}) {
  const selected = pickLatestVendingsFile(dataDir);
  if (!selected || !fs.existsSync(selected.fullPath)) return { source: null, rows: [], byDisplayNumber: new Map(), metadata: { rows: 0, indexedRows: 0, error: 'Файл vendings.csv не найден' } };
  const franchiseeId = resolveFranchiseeId(options.franchiseeId || franchiseeIdForDataDir(dataDir));
  const sourceKey = sourceCacheKey(selected.fullPath);
  const key = sourceKey + ':' + franchiseeId;
  if (!options.force && indexCache.has(key)) return indexCache.get(key);
  let source = sourceIndexes.get(sourceKey);
  if (!source || options.force) {
    source = buildVendingsIndexFromFile(selected.fullPath, options);
    sourceIndexes.set(sourceKey, source);
    if (options.force) for (const cacheKey of indexCache.keys()) if (cacheKey.startsWith(sourceKey + ':')) indexCache.delete(cacheKey);
    while (sourceIndexes.size > 4) sourceIndexes.delete(sourceIndexes.keys().next().value);
  }
  if (franchiseeId && !source.metadata.hasFranchiseeIdColumn) {
    const error = new Error('В vending отсутствует franchisee_id. Загрузите новую выгрузку с ID франшизы.');
    error.status = 422;
    throw error;
  }
  const index = { ...source, rows: source.rows, metadata: { ...source.metadata } };
  index.rows = index.rows.filter((row) => !row.deletedAt && (!franchiseeId || row.franchiseeId === franchiseeId));
  index.byDisplayNumber = new Map(index.rows.filter((row) => row.key).map((row) => [row.key, row]));
  index.metadata.rows = index.rows.length;
  index.metadata.indexedRows = index.byDisplayNumber.size;
  index.metadata.franchiseeId = franchiseeId;
  index.byId = new Map(index.rows.filter((row) => row.id).map((row) => [row.id, row]));
  indexCache.set(key, index);
  while (indexCache.size > 32) indexCache.delete(indexCache.keys().next().value);
  return index;
}

function rebuildVendingsIndex(dataDir, options = {}) {
  return getVendingsIndex(dataDir, { ...options, force: true });
}

function vendingsIndexDiagnostics(dataDir) {
  const source = describeVendingsSource(dataDir);
  const selected = source.active?.name ? getVendingsIndex(dataDir) : null;
  return {
    source,
    index: selected ? selected.metadata : { rows: 0, indexedRows: 0, error: 'Активный vendings.csv не найден' }
  };
}

module.exports = {
  buildVendingsIndexFromFile,
  getVendingsIndex,
  rebuildVendingsIndex,
  vendingsIndexDiagnostics,
  mapVendingsRows
};

