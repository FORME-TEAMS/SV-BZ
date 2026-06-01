const fs = require('fs');
const path = require('path');
const { decodeCsvBuffer, parseCsvText } = require('./csvService');
const { listVendingsFiles, listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
const EXCLUDED_MACHINE_PREFIXES = ['ldx', 'nas_rus'];
const EXCLUDED_MACHINE_PREFIX_LABEL = 'ldx/LDX/nas_rus';
const EXCLUDED_VENDING_TYPES = ['ldx', 'nas_rus'];

function normalizeText(value) {
  return String(value || '').trim();
}

function normalizeNumber(value) {
  const parsed = Number(String(value || '').trim().replace(',', '.'));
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

function pickVendingsFile(dataDir = DEFAULT_DATA_DIR) {
  const files = listVendingsFiles(dataDir);
  if (!files.length) return null;
  return { name: files[0], fullPath: path.join(dataDir, files[0]) };
}

function findHeaderIndex(headers, patterns, fallback = -1) {
  const normalized = (headers || []).map((value) => normalizeText(value).toLowerCase());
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

function isExcludedMachine(machine) {
  if (machine && typeof machine === 'object') {
    return [machine.displayNumber, machine.placeName, machine.address, machine.name].some(hasExcludedMachinePrefix);
  }
  return hasExcludedMachinePrefix(machine);
}

function isHiddenLocation(placeName) {
  return normalizeText(placeName).startsWith('@');
}

function parseVendingsForPolygonStats(filePath) {
  const text = decodeCsvBuffer(fs.readFileSync(filePath));
  const parsed = parseCsvText(text, { headers: true });
  const headers = parsed.headers || [];
  const rows = parsed.rows || [];
  const displayIdx = findHeaderIndex(headers, [/displaynumber/, /display_number/, /номер.*аппарат/, /^id.*вендинг/, /^machine/], 2);
  const placeIdx = findHeaderIndex(headers, [/^placename$/, /place_name/, /location.*name/, /локац/, /назван/], 1);
  const addressIdx = findHeaderIndex(headers, [/^address$/, /адрес/, /location.*address/], -1);
  const nameIdx = findHeaderIndex(headers, [/^name$/, /^title$/, /display.*name/, /machine.*name/, /название/], -1);
  const vendingTypeIdx = findHeaderIndex(headers, [/^vendingtype$/, /vending_type/, /тип.*вендинг/, /тип.*аппарат/], -1);
  const statusIdx = findHeaderIndex(headers, [/^status$/, /статус/], 8);
  const latIdx = findHeaderIndex(headers, [/locationlatitude/, /latitude/, /широт/], 20);
  const lonIdx = findHeaderIndex(headers, [/locationlongitude/, /longitude/, /долгот/], 21);
  const totalIdx = findHeaderIndex(headers, [/cellstotal/, /cells total/, /всего.*ячеек/, /total.*cell/], 4);
  const freeIdx = findHeaderIndex(headers, [/freecellscount/, /free cells count/, /пуст.*ячеек/, /свободн.*ячеек/, /free.*cell/], 5);
  const dustIdx = findHeaderIndex(headers, [/запыл/, /dust/, /fill.*percent/, /filled.*percent/, /occupancy.*percent/, /процент.*заполн/], -1);

  return rows.map((row) => {
    const cells = row.values || [];
    const totalCells = normalizeNumber(cells[totalIdx]);
    const freeCells = normalizeNumber(cells[freeIdx]);
    const dustPercent = calculateDustPercent(totalCells, freeCells, dustIdx >= 0 ? cells[dustIdx] : '');
    return {
      displayNumber: normalizeText(cells[displayIdx]),
      placeName: normalizeText(cells[placeIdx]),
      address: addressIdx >= 0 ? normalizeText(cells[addressIdx]) : '',
      name: nameIdx >= 0 && nameIdx !== placeIdx ? normalizeText(cells[nameIdx]) : '',
      vendingType: vendingTypeIdx >= 0 ? normalizeText(cells[vendingTypeIdx]) : '',
      status: normalizeText(cells[statusIdx]).toLowerCase(),
      lat: normalizeNumber(cells[latIdx]),
      lon: normalizeNumber(cells[lonIdx]),
      totalCells,
      freeCells,
      dustPercent: Number.isFinite(dustPercent) ? dustPercent : null,
      isEmpty: Number.isFinite(dustPercent) && dustPercent === 0,
      isFull: Number.isFinite(dustPercent) && dustPercent === 100
    };
  });
}

function buildPolygonStats({ polygon = '', dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR } = {}) {
  const vendings = pickVendingsFile(dataDir);
  if (!vendings || !fs.existsSync(vendings.fullPath)) throw new Error('Файл vendings*.csv не найден в /data');
  const selectedPolygon = readPolygon(polygon, polygonsDir);
  if (polygon && !selectedPolygon) throw new Error('Полигон не найден');
  const rows = parseVendingsForPolygonStats(vendings.fullPath);
  const excluded = { vendingType: 0, machinePrefix: 0, notResponding: 0, hiddenLocation: 0, invalidCoordinates: 0, outsidePolygon: 0 };
  const availabilityMachines = [];
  const machines = [];

  rows.forEach((row) => {
    if (!row.displayNumber) return;
    if (isExcludedVendingType(row.vendingType)) { excluded.vendingType += 1; return; }
    if (isExcludedMachine(row)) { excluded.machinePrefix += 1; return; }
    if (isHiddenLocation(row.placeName)) { excluded.hiddenLocation += 1; return; }
    if (!Number.isFinite(row.lat) || !Number.isFinite(row.lon)) { excluded.invalidCoordinates += 1; return; }
    if (selectedPolygon && !pointInPolygonGeometry(row.lon, row.lat, selectedPolygon.geometry)) { excluded.outsidePolygon += 1; return; }
    availabilityMachines.push(row);
    if (isExcludedStatus(row.status)) { excluded.notResponding += 1; return; }
    machines.push(row);
  });

  const total = machines.length;
  const availabilityTotal = availabilityMachines.length;
  const online = availabilityMachines.filter((row) => row.status === 'ok').length;
  const notResponding = availabilityMachines.filter((row) => row.status === 'not_responding').length;
  const empty = machines.filter((row) => row.isEmpty).length;
  const full = machines.filter((row) => row.isFull).length;
  const hasSelectedPolygon = Boolean(selectedPolygon);
  const machineListLimit = hasSelectedPolygon ? machines.length : 500;
  const responseMachines = hasSelectedPolygon ? machines : machines.slice(0, machineListLimit);
  return {
    vendingsFile: vendings.name,
    selectedPolygon: selectedPolygon?.name || '',
    polygons: listPolygonFiles(polygonsDir),
    generatedAt: new Date().toISOString(),
    listLimit: {
      applied: !hasSelectedPolygon && machines.length > machineListLimit,
      limit: machineListLimit,
      returned: responseMachines.length,
      total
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
      excluded
    },
    machines: responseMachines.map((row) => ({
      displayNumber: row.displayNumber,
      placeName: row.placeName,
      address: row.address,
      name: row.name,
      vendingType: row.vendingType,
      status: row.status,
      totalCells: Number.isFinite(row.totalCells) ? row.totalCells : null,
      freeCells: Number.isFinite(row.freeCells) ? row.freeCells : null,
      dustPercent: Number.isFinite(row.dustPercent) ? row.dustPercent : null,
      isEmpty: row.isEmpty,
      isFull: row.isFull,
      lat: row.lat,
      lon: row.lon
    }))
  };
}

module.exports = {
  EXCLUDED_MACHINE_PREFIXES,
  EXCLUDED_MACHINE_PREFIX_LABEL,
  EXCLUDED_VENDING_TYPES,
  buildPolygonStats,
  parseVendingsForPolygonStats,
  listPolygonFiles: (polygonsDir = DEFAULT_POLYGONS_DIR) => listPolygonFiles(polygonsDir)
};
