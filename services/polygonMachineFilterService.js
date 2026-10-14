const { offlineInfo, parseOfflineHours } = require('./vendingOffline');
const { franchiseeName, resolveFranchiseeId, franchiseeIdForDataDir } = require('./franchiseDirectory');
const fs = require('fs');
const path = require('path');
const { parseCsvFileCached, decodeCsvBuffer, parseDelimitedLine, detectDelimiter } = require('./csvService');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');
const { pickLatestVendingsFile, vendingsSourceDir } = require('./vendingsFileService');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');

function normalizeText(value) { return String(value || '').trim(); }
function normalizeMachine(value) { return normalizeText(value).toLowerCase(); }
function normalizeNumber(value) {
  const raw = String(value ?? '').trim().replace(',', '.');
  if (!raw) return Number.NaN;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase().replace(/_/g, ''));
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}
function pickVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  const latestVendings = pickLatestVendingsFile(dataDir);
  if (latestVendings) return latestVendings;
  const mapExport = path.join(vendingsSourceDir(dataDir), 'vendings_map_export_ru.csv');
  if (fs.existsSync(mapExport)) return { name: 'vendings_map_export_ru.csv', fullPath: mapExport };
  return null;
}
function detectStationColumn(headers = []) {
  const idx = findHeaderIndex(headers, [/^station_id$/, /^station[ _-]?id$/, /station.*id/, /номер.*аппарат/, /аппарат/, /display.*number/, /^machine/], -1);
  if (idx >= 0) return idx;
  return headers.length > 1 ? 1 : 0;
}
function hasInputBom(buffer) {
  return Boolean(buffer?.length >= 2 && (
    (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf)
    || (buffer[0] === 0xff && buffer[1] === 0xfe)
    || (buffer[0] === 0xfe && buffer[1] === 0xff)
  ));
}
function splitPreservedLines(text) {
  const value = String(text || '').replace(/^\uFEFF/, '');
  const lines = [];
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char !== '\n' && char !== '\r') continue;
    let separator = char;
    if (char === '\r' && value[i + 1] === '\n') {
      separator = '\r\n';
      i += 1;
    }
    lines.push({ raw: value.slice(start, i + 1 - separator.length), separator });
    start = i + 1;
  }
  if (start < value.length) lines.push({ raw: value.slice(start), separator: '' });
  return lines;
}
function parseMachineUpload(buffer) {
  const text = decodeCsvBuffer(buffer);
  const lines = splitPreservedLines(text);
  if (!lines.length) return { headers: [], rows: [], delimiter: ',', stationIdx: 0, numbers: [], hasBom: hasInputBom(buffer), fileName: '' };
  const delimiter = detectDelimiter(lines[0].raw);
  const headers = parseDelimitedLine(lines[0].raw.replace(/^\uFEFF/, ''), delimiter);
  const stationIdx = detectStationColumn(headers);
  const rows = lines.slice(1).map((line, index) => {
    const values = parseDelimitedLine(line.raw, delimiter);
    return {
      rowNumber: index + 2,
      raw: line.raw,
      separator: line.separator,
      values,
      stationId: normalizeText(values?.[stationIdx])
    };
  });
  const numbers = [];
  const seen = new Set();
  rows.forEach((row) => {
    const value = row.stationId;
    if (!value || /номер|аппарат|display|machine|vending|station_id/i.test(value)) return;
    const key = normalizeMachine(value);
    if (seen.has(key)) return;
    seen.add(key);
    numbers.push(value);
  });
  return { headers, headerRaw: lines[0].raw, headerSeparator: lines[0].separator, rows, delimiter, stationIdx, numbers, hasBom: hasInputBom(buffer), fileName: '' };
}
function parseMachineNumberUpload(buffer) {
  return parseMachineUpload(buffer).numbers;
}
function matchedOriginalRows(upload, matchedKeys) {
  const exported = new Set();
  return (upload.rows || []).filter((row) => {
    const key = normalizeMachine(row.stationId);
    if (!matchedKeys.has(key) || exported.has(key)) return false;
    exported.add(key);
    return true;
  });
}
function mapExportCell(value = '') {
  const text = normalizeText(value).replace(/[\r\n]+/g, ' ');
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function mapExportDescription(machine = {}) {
  const title = machine.placeName || machine.name || '';
  const address = machine.address || '';
  if (title && address) return `${title} / ${address}`;
  return title || address || '';
}
function buildFilteredOriginalCsv(_upload, _matchedKeys, machines = []) {
  const rows = ['Широта,Долгота,Описание,Подпись'];
  machines.forEach((machine) => {
    const lat = Number.isFinite(machine.lat) ? String(machine.lat) : '';
    const lon = Number.isFinite(machine.lon) ? String(machine.lon) : '';
    rows.push([
      lat,
      lon,
      mapExportCell(mapExportDescription(machine)),
      mapExportCell(machine.displayNumber)
    ].join(','));
  });
  return rows.join('\n');
}
function parseVendings(filePath, { now = new Date() } = {}) {
  const parsed = parseCsvFileCached(filePath, { headers: true });
  const headers = parsed.headers || [];
  const franchiseeIdIdx = findHeaderIndex(headers, [/^franchiseeid$/], -1);
  const idIdx = findHeaderIndex(headers, [/^id$/], -1);
  const locationIdIdx = findHeaderIndex(headers, [/^locationid$/], -1);
  const deletedAtIdx = findHeaderIndex(headers, [/^deletedat$/], -1);
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], -1);
  const placeIdx = findHeaderIndex(headers, [/^locationname$/], -1) >= 0
    ? findHeaderIndex(headers, [/^locationname$/], -1) : findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], -1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], -1);
  const latIdx = findHeaderIndex(headers, [/^latitude$/], -1) >= 0
    ? findHeaderIndex(headers, [/^latitude$/], -1) : findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], -1);
  const lonIdx = findHeaderIndex(headers, [/^longitude$/], -1) >= 0
    ? findHeaderIndex(headers, [/^longitude$/], -1) : findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], -1);
  const totalIdx = findHeaderIndex(headers, [/^cellstotal$/, /cells total/, /всего.*ячеек/, /total.*cell/], -1);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], -1);
  const updatedAtIdx = findHeaderIndex(headers, [/^updatedat$/, /^updated_at$/, /обновл/], -1);
  const offlineSinceIdx = findHeaderIndex(headers, [/^offlinesince$/], -1);
  const offlineHoursIdx = findHeaderIndex(headers, [/^offlinehours$/], -1);
  const disconnectionsIdx = findHeaderIndex(headers, [/^disconnections$/, /отключ/], -1);

  const rows = [];
  (parsed.rows || []).forEach((row) => {
    const cells = row.values || [];
    const displayNumber = normalizeText(cells[displayIdx]);
    if (!displayNumber) return;
    rows.push({
      displayNumber,
      id: normalizeText(cells[idIdx]),
      locationId: normalizeText(cells[locationIdIdx]),
      franchiseeId: resolveFranchiseeId(cells[franchiseeIdIdx]),
      deletedAt: normalizeText(cells[deletedAtIdx]),
      key: normalizeMachine(displayNumber),
      placeName: placeIdx >= 0 ? normalizeText(cells[placeIdx]) : '',
      address: addressIdx >= 0 ? normalizeText(cells[addressIdx]) : '',
      name: nameIdx >= 0 && nameIdx !== placeIdx ? normalizeText(cells[nameIdx]) : '',
      status: normalizeText(cells[statusIdx]).toLowerCase(),
      lat: normalizeNumber(cells[latIdx]),
      lon: normalizeNumber(cells[lonIdx]),
      totalCells: totalIdx >= 0 ? normalizeNumber(cells[totalIdx]) : null,
      freeCells: freeIdx >= 0 ? normalizeNumber(cells[freeIdx]) : null,
      updatedAt: updatedAtIdx >= 0 ? normalizeText(cells[updatedAtIdx]) : '',
      ...offlineInfo(cells[statusIdx], cells[disconnectionsIdx], now, cells[offlineSinceIdx], cells[offlineHoursIdx]),
      offlineHoursReported: parseOfflineHours(cells[offlineHoursIdx]),
      disconnections: disconnectionsIdx >= 0 ? normalizeText(cells[disconnectionsIdx]) : ''
    });
  });
  return rows;
}
function buildPolygonMachineFilter({ selectedPolygons = [], uploadBuffer, uploadFileName = '', dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR } = {}) {
  const polygonNames = Array.from(new Set((selectedPolygons || []).map(String).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ru'));
  if (!polygonNames.length) throw new Error('Выберите хотя бы один полигон');
  if (!uploadBuffer) throw new Error('Прикрепите CSV файл со столбцом B station_id');
  const vendings = pickVendingsFile(dataDir);
  if (!vendings) throw new Error('Файл vendings*.csv или vendings_map_export_ru.csv не найден в /data');
  const polygons = polygonNames.map((name) => readPolygon(name, polygonsDir)).filter(Boolean);
  if (!polygons.length) throw new Error('Выбранные полигоны не найдены');
  const upload = parseMachineUpload(uploadBuffer);
  upload.fileName = uploadFileName || '';
  const uploadNumbers = upload.numbers;
  const uploadedKeys = new Set(uploadNumbers.map(normalizeMachine));
  const vendingsByNumber = new Map();
  parseVendings(vendings.fullPath).filter((row) => !row.deletedAt && (!franchiseeIdForDataDir(dataDir) || row.franchiseeId === franchiseeIdForDataDir(dataDir))).forEach((row) => { if (uploadedKeys.has(row.key) && !vendingsByNumber.has(row.key)) vendingsByNumber.set(row.key, row); });

  const matched = [];
  const matchedKeys = new Set();
  const outsidePolygon = [];
  const missingInVendings = [];
  const invalidCoordinates = [];
  const byPolygon = new Map(polygons.map((polygon) => [polygon.name, { polygon: polygon.name, total: 0, machines: [] }]));

  uploadNumbers.forEach((displayNumber) => {
    const vending = vendingsByNumber.get(normalizeMachine(displayNumber));
    if (!vending) { missingInVendings.push({ displayNumber }); return; }
    if (!Number.isFinite(vending.lat) || !Number.isFinite(vending.lon)) { invalidCoordinates.push(vending); return; }
    const polygon = polygons.find((item) => pointInPolygonGeometry(vending.lon, vending.lat, item.geometry));
    if (!polygon) { outsidePolygon.push(vending); return; }
    const machine = { ...vending, polygon: polygon.name };
    matched.push(machine);
    matchedKeys.add(vending.key);
    const bucket = byPolygon.get(polygon.name);
    bucket.total += 1;
    bucket.machines.push(machine);
  });

  const polygonResults = Array.from(byPolygon.values()).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'));
  const filteredRows = matchedOriginalRows(upload, matchedKeys);
  const sortedMachines = matched.sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru') || normalizeMachine(a.displayNumber).localeCompare(normalizeMachine(b.displayNumber), 'ru', { numeric: true }));
  return {
    success: true,
    vendingsFile: vendings.name,
    selectedPolygons: polygonNames,
    uploadedCount: uploadNumbers.length,
    uploadedRowsCount: upload.rows.filter((row) => row.stationId).length,
    matchedCount: matched.length,
    filteredRowsCount: filteredRows.length,
    outsidePolygonCount: outsidePolygon.length,
    missingInVendingsCount: missingInVendings.length,
    invalidCoordinatesCount: invalidCoordinates.length,
    polygons: polygonResults,
    machines: sortedMachines,
    filteredCsv: buildFilteredOriginalCsv(upload, matchedKeys, sortedMachines),
    originalFileName: upload.fileName,
    originalHeaders: upload.headers,
    stationColumnIndex: upload.stationIdx,
    outsidePolygon,
    missingInVendings,
    invalidCoordinates
  };
}

module.exports = {
  buildPolygonMachineFilter,
  listPolygonFiles,
  parseMachineNumberUpload,
  parseMachineUpload,
  matchedOriginalRows,
  parseVendings,
  pickVendingsFile
};

