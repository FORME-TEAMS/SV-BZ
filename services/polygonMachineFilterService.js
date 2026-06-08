const fs = require('fs');
const path = require('path');
const { parseCsvBuffer, parseCsvText, decodeCsvBuffer, csvEscape } = require('./csvService');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');

function normalizeText(value) { return String(value || '').trim(); }
function normalizeMachine(value) { return normalizeText(value).toLowerCase(); }
function normalizeNumber(value) {
  const parsed = Number(String(value || '').trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase());
  const idx = normalized.findIndex((value) => patterns.some((pattern) => pattern.test(value)));
  return idx >= 0 ? idx : fallback;
}
function pickVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  const exactVendings = path.join(dataDir, 'vendings.csv');
  if (fs.existsSync(exactVendings)) return { name: 'vendings.csv', fullPath: exactVendings };
  const mapExport = path.join(dataDir, 'vendings_map_export_ru.csv');
  if (fs.existsSync(mapExport)) return { name: 'vendings_map_export_ru.csv', fullPath: mapExport };
  return null;
}
function detectStationColumn(headers = []) {
  const idx = findHeaderIndex(headers, [/^station_id$/, /^station[ _-]?id$/, /station.*id/, /номер.*аппарат/, /аппарат/, /display.*number/, /^machine/], -1);
  if (idx >= 0) return idx;
  return headers.length > 1 ? 1 : 0;
}
function parseMachineUpload(buffer) {
  const parsed = parseCsvBuffer(buffer, { headers: true });
  const headers = parsed.headers || [];
  const stationIdx = detectStationColumn(headers);
  const rows = (parsed.rows || []).map((row) => ({
    rowNumber: row.rowNumber,
    values: row.values || [],
    stationId: normalizeText(row.values?.[stationIdx])
  }));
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
  return { headers, rows, delimiter: parsed.delimiter || ',', stationIdx, numbers };
}
function parseMachineNumberUpload(buffer) {
  return parseMachineUpload(buffer).numbers;
}
function buildFilteredOriginalCsv(upload, matchedKeys) {
  const columnCount = Math.max(upload.headers.length, ...upload.rows.map((row) => row.values.length), 0);
  const headers = Array.from({ length: columnCount }, (_, index) => upload.headers[index] ?? '');
  const lines = [headers.map((value) => csvEscape(value, upload.delimiter)).join(upload.delimiter)];
  upload.rows.forEach((row) => {
    if (!matchedKeys.has(normalizeMachine(row.stationId))) return;
    const values = Array.from({ length: columnCount }, (_, index) => row.values[index] ?? '');
    lines.push(values.map((value) => csvEscape(value, upload.delimiter)).join(upload.delimiter));
  });
  return `\uFEFF${lines.join('\n')}`;
}
function parseVendings(filePath) {
  const text = decodeCsvBuffer(fs.readFileSync(filePath));
  const parsed = parseCsvText(text, { headers: true });
  const headers = parsed.headers || [];
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], 2);
  const placeIdx = findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], -1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], 8);
  const latIdx = findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], 20);
  const lonIdx = findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], 21);
  const totalIdx = findHeaderIndex(headers, [/cellstotal/, /cells total/, /всего.*ячеек/, /total.*cell/], -1);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], -1);

  const rows = [];
  (parsed.rows || []).forEach((row) => {
    const cells = row.values || [];
    const displayNumber = normalizeText(cells[displayIdx]);
    if (!displayNumber) return;
    rows.push({
      displayNumber,
      key: normalizeMachine(displayNumber),
      placeName: placeIdx >= 0 ? normalizeText(cells[placeIdx]) : '',
      address: addressIdx >= 0 ? normalizeText(cells[addressIdx]) : '',
      name: nameIdx >= 0 && nameIdx !== placeIdx ? normalizeText(cells[nameIdx]) : '',
      status: normalizeText(cells[statusIdx]).toLowerCase(),
      lat: normalizeNumber(cells[latIdx]),
      lon: normalizeNumber(cells[lonIdx]),
      totalCells: totalIdx >= 0 ? normalizeNumber(cells[totalIdx]) : null,
      freeCells: freeIdx >= 0 ? normalizeNumber(cells[freeIdx]) : null
    });
  });
  return rows;
}
function buildPolygonMachineFilter({ selectedPolygons = [], uploadBuffer, dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR } = {}) {
  const polygonNames = Array.from(new Set((selectedPolygons || []).map(String).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ru'));
  if (!polygonNames.length) throw new Error('Выберите хотя бы один полигон');
  if (!uploadBuffer) throw new Error('Прикрепите CSV файл со столбцом B station_id');
  const vendings = pickVendingsFile(dataDir);
  if (!vendings) throw new Error('Файл vendings.csv или vendings_map_export_ru.csv не найден в /data');
  const polygons = polygonNames.map((name) => readPolygon(name, polygonsDir)).filter(Boolean);
  if (!polygons.length) throw new Error('Выбранные полигоны не найдены');
  const upload = parseMachineUpload(uploadBuffer);
  const uploadNumbers = upload.numbers;
  const uploadedKeys = new Set(uploadNumbers.map(normalizeMachine));
  const vendingsByNumber = new Map();
  parseVendings(vendings.fullPath).forEach((row) => { if (uploadedKeys.has(row.key) && !vendingsByNumber.has(row.key)) vendingsByNumber.set(row.key, row); });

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
  return {
    success: true,
    vendingsFile: vendings.name,
    selectedPolygons: polygonNames,
    uploadedCount: uploadNumbers.length,
    uploadedRowsCount: upload.rows.filter((row) => row.stationId).length,
    matchedCount: matched.length,
    filteredRowsCount: upload.rows.filter((row) => matchedKeys.has(normalizeMachine(row.stationId))).length,
    outsidePolygonCount: outsidePolygon.length,
    missingInVendingsCount: missingInVendings.length,
    invalidCoordinatesCount: invalidCoordinates.length,
    polygons: polygonResults,
    machines: matched.sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru') || normalizeMachine(a.displayNumber).localeCompare(normalizeMachine(b.displayNumber), 'ru', { numeric: true })),
    filteredCsv: buildFilteredOriginalCsv(upload, matchedKeys),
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
  parseVendings,
  pickVendingsFile
};
