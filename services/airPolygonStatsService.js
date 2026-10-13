const fs = require('fs');
const path = require('path');
const { parseVendingsForPolygonStats, resolveCityDataDir } = require('./polygonStatsService');
const { listPolygonFiles, readPolygon, pointInPolygonGeometry } = require('./heatmapService');
const { pickLatestVendingsFile } = require('./vendingsFileService');
const { resolveCity } = require('./cityDirectory');

function airPolygonsDir(dataDir = path.join(process.cwd(), 'data'), override = '') {
  return override || path.join(dataDir, 'air');
}

function percent(value, total) {
  return total ? Number(((Number(value || 0) / Number(total || 0)) * 100).toFixed(2)) : 0;
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Number((Math.round(Number(value || 0) * factor) / factor).toFixed(digits));
}

function stationInPolygon(row, polygon) {
  return Number.isFinite(row.lat) && Number.isFinite(row.lon) && pointInPolygonGeometry(row.lon, row.lat, polygon.geometry);
}

function stationStats(rows = []) {
  const totalStations = rows.length;
  const totalCells = rows.reduce((sum, row) => sum + Math.max(0, Number(row.totalCells || 0)), 0);
  const emptyCells = rows.reduce((sum, row) => sum + Math.max(0, Number(row.freeCells || 0)), 0);
  const hasCellCounts = rows.length > 0 && rows.every((row) => Number.isFinite(row.totalCells) && Number.isFinite(row.freeCells));
  const filledCells = hasCellCounts ? Math.max(0, totalCells - emptyCells) : null;
  const okStations = rows.filter((row) => String(row.status || '').toLowerCase() === 'ok').length;
  const offlineRows = rows.filter((row) => String(row.status || '').toLowerCase() === 'not_responding');
  const hasOfflineDurations = offlineRows.every((row) => Number.isFinite(row.offlineHours));
  const averageOfflineDays = offlineRows.length
    ? (hasOfflineDurations ? round(offlineRows.reduce((sum, row) => sum + Math.max(0, Number(row.offlineHours) / 24), 0) / offlineRows.length, 1) : null)
    : 0;
  return {
    totalStations,
    averageFillPercent: hasCellCounts ? percent(filledCells, totalCells) : null,
    availabilityPercent: percent(okStations, totalStations),
    filledCells,
    emptyCells: hasCellCounts ? emptyCells : null,
    averageOfflineDays,
    offlineStations: offlineRows.length,
  };
}

function airPolygonSourceCity(fileName = '', fallbackCity = '76663cd1-710b-490f-aabc-997660fee3f7') {
  const name = path.basename(String(fileName || '')).toLowerCase();
  if (['внуково.geojson', 'домодедово.geojson', 'шереметьево.geojson'].includes(name)) return '76663cd1-710b-490f-aabc-997660fee3f7';
  if (name === 'пулково.geojson') return '77058ee0-dccc-4341-96bd-0d2f13951df4';
  if (name === 'адлер.geojson') return 'd6292266-0163-443d-ba68-ae5250b15fe2';
  return resolveCity(fallbackCity || '76663cd1-710b-490f-aabc-997660fee3f7');
}

function vendingsForCity(dataDir, city) {
  const resolvedCity = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  const cityDataDir = resolveCityDataDir(dataDir, resolvedCity);
  const vendings = pickLatestVendingsFile(cityDataDir) || pickLatestVendingsFile(dataDir);
  if (!vendings?.fullPath || !fs.existsSync(vendings.fullPath)) throw new Error(`Файл vendings*.csv не найден для франшизы ${resolvedCity}`);
  return { city: resolvedCity, vendings, rows: parseVendingsForPolygonStats(vendings.fullPath, { includeRawValues: false, cache: true, franchiseeId: resolvedCity }) };
}

function buildAirPolygonStats({ dataDir = path.join(process.cwd(), 'data'), polygonsDir = '', city = '76663cd1-710b-490f-aabc-997660fee3f7', polygon = '' } = {}) {
  const fallbackCity = resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7');
  const airDir = airPolygonsDir(dataDir, polygonsDir);
  const polygonFiles = listPolygonFiles(airDir);
  const selected = String(polygon || '').trim();
  const selectedFiles = selected
    ? polygonFiles.filter((name) => name.toLowerCase() === selected.toLowerCase() || name.toLowerCase().includes(selected.toLowerCase()))
    : polygonFiles;
  const vendingsCache = new Map();
  const polygons = selectedFiles.map((fileName) => readPolygon(fileName, airDir)).filter(Boolean);
  const stats = polygons.map((item) => {
    const sourceCity = airPolygonSourceCity(item.name, fallbackCity);
    if (!vendingsCache.has(sourceCity)) vendingsCache.set(sourceCity, vendingsForCity(dataDir, sourceCity));
    const source = vendingsCache.get(sourceCity);
    if (source.rows.length && !source.rows.some((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon))) {
      const error = new Error('В vending нет координат. Для AIR-полигонов нужен источник координат по location_id.');
      error.status = 422;
      throw error;
    }
    const stations = source.rows.filter((row) => stationInPolygon(row, item));
    return { polygon: item.name, sourceCity: source.city, vendingsFile: source.vendings.name, ...stationStats(stations) };
  }).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'));
  return {
    success: true,
    city: fallbackCity,
    vendingsFile: Array.from(new Set(stats.map((row) => `${row.sourceCity}: ${row.vendingsFile}`))).join('; '),
    polygonsDir: airDir,
    polygons: polygonFiles,
    selectedPolygon: selected,
    count: stats.length,
    stats,
  };
}

module.exports = { airPolygonsDir, airPolygonSourceCity, buildAirPolygonStats, stationStats };

