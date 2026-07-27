const fs = require('fs');
const path = require('path');
const { parseCsvFile } = require('./csvService');
const { pickLatestVendingsFile, describeVendingsSource } = require('./vendingsFileService');

const indexCache = new Map();
const VENDINGS_INDEX_CACHE_LIMIT = Math.max(2, Number(process.env.VENDINGS_INDEX_CACHE_LIMIT || 8));

function normalizeText(value) {
  return String(value || '').trim();
}

function normalizeNumber(value) {
  const parsed = Number(String(value || '').trim().replace(',', '.'));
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
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase());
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

function offlineInfo(status, disconnectionsValue, now = new Date()) {
  if (normalizeText(status).toLowerCase() !== 'not_responding') return { offlineSince: '', offlineHours: null, isOfflineOver24h: false };
  const sinceMs = currentDisconnectionMs(disconnectionsValue);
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
  return JSON.stringify({ filePath: path.resolve(filePath), size: stat.size, mtimeMs: stat.mtimeMs });
}

function mapVendingsRows(parsed, { now = new Date() } = {}) {
  const headers = parsed.headers || [];
  const rows = parsed.rows || [];
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], 2);
  const placeIdx = findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], 1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const vendingTypeIdx = findHeaderIndex(headers, [/^vendingtype$/, /vending_type/, /тип.*вендинг/, /тип.*аппарат/], -1);
  const cityIdx = findHeaderIndex(headers, [/^city$/, /город/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], 8);
  const latIdx = findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], 20);
  const lonIdx = findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], 21);
  const totalIdx = findHeaderIndex(headers, [/cellstotal/, /cells total/, /всего.*ячеек/, /total.*cell/], 4);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], 5);
  const dustIdx = findHeaderIndex(headers, [/запыл/, /dust/, /fill.*percent/, /filled.*percent/, /occupancy.*percent/, /процент.*заполн/], -1);
  const disconnectionsIdx = findHeaderIndex(headers, [/^disconnections$/, /отключ/, /disconnect/], -1);
  const openTimeIdx = findHeaderIndex(headers, [/locationopentime/, /open.*time/, /время.*откры/, /открыт.*с/], -1);
  const closeTimeIdx = findHeaderIndex(headers, [/locationclosetime/, /close.*time/, /время.*закры/, /закрыт.*в|до/], -1);
  const hiddenIdx = findHeaderIndex(headers, [/^hidden$/, /скрыт/], -1);
  const franchiseeIdx = findHeaderIndex(headers, [/^franchiseename$/, /franchisee.*name/, /франчайз/, /партнер/], -1);

  return rows.map((row) => {
    const cells = row.values || [];
    const totalCells = normalizeNumber(cells[totalIdx]);
    const freeCells = normalizeNumber(cells[freeIdx]);
    const status = normalizeText(cells[statusIdx]).toLowerCase();
    const offline = offlineInfo(status, disconnectionsIdx >= 0 ? cells[disconnectionsIdx] : '', now);
    const dustPercent = calculateDustPercent(totalCells, freeCells, dustIdx >= 0 ? cells[dustIdx] : '');
    const displayNumber = normalizeText(cells[displayIdx]);
    return {
      key: displayNumber.toLowerCase(),
      rawText: [cells[displayIdx], cells[placeIdx], cells[addressIdx], cells[nameIdx], cells[vendingTypeIdx]].map(normalizeText).filter(Boolean).join(' '),
      displayNumber,
      placeName: normalizeText(cells[placeIdx]),
      address: addressIdx >= 0 ? normalizeText(cells[addressIdx]) : '',
      city: cityIdx >= 0 ? normalizeText(cells[cityIdx]) : '',
      name: nameIdx >= 0 && nameIdx !== placeIdx ? normalizeText(cells[nameIdx]) : '',
      vendingType: vendingTypeIdx >= 0 ? normalizeText(cells[vendingTypeIdx]) : '',
      franchiseeName: franchiseeIdx >= 0 ? normalizeText(cells[franchiseeIdx]) : '',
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
  const key = sourceCacheKey(selected.fullPath);
  if (!options.force && indexCache.has(key)) {
    const cached = indexCache.get(key);
    indexCache.delete(key);
    indexCache.set(key, cached);
    return cached;
  }
  const index = buildVendingsIndexFromFile(selected.fullPath, options);
  indexCache.set(key, index);
  while (indexCache.size > VENDINGS_INDEX_CACHE_LIMIT) indexCache.delete(indexCache.keys().next().value);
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
