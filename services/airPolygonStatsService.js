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
  const filledCells = Math.max(0, totalCells - emptyCells);
  const okStations = rows.filter((row) => String(row.status || '').toLowerCase() === 'ok').length;
  const offlineRows = rows.filter((row) => String(row.status || '').toLowerCase() === 'not_responding');
  const averageOfflineDays = offlineRows.length
    ? round(offlineRows.reduce((sum, row) => sum + Math.max(0, Number(row.offlineHours || 0) / 24), 0) / offlineRows.length, 1)
    : 0;
  return {
    totalStations,
    averageFillPercent: percent(filledCells, totalCells),
    availabilityPercent: percent(okStations, totalStations),
    filledCells,
    emptyCells,
    averageOfflineDays,
    offlineStations: offlineRows.length,
  };
}

function buildAirPolygonStats({ dataDir = path.join(process.cwd(), 'data'), polygonsDir = '', city = 'Москва', polygon = '' } = {}) {
  const resolvedCity = resolveCity(city || 'Москва');
  const cityDataDir = resolveCityDataDir(dataDir, resolvedCity);
  const vendings = pickLatestVendingsFile(cityDataDir) || pickLatestVendingsFile(dataDir);
  if (!vendings?.fullPath || !fs.existsSync(vendings.fullPath)) throw new Error('Файл vendings*.csv не найден в /data');
  const airDir = airPolygonsDir(dataDir, polygonsDir);
  const polygonFiles = listPolygonFiles(airDir);
  const selected = String(polygon || '').trim();
  const selectedFiles = selected
    ? polygonFiles.filter((name) => name.toLowerCase() === selected.toLowerCase() || name.toLowerCase().includes(selected.toLowerCase()))
    : polygonFiles;
  const rows = parseVendingsForPolygonStats(vendings.fullPath, { includeRawValues: false, cache: true });
  const polygons = selectedFiles.map((fileName) => readPolygon(fileName, airDir)).filter(Boolean);
  const stats = polygons.map((item) => {
    const stations = rows.filter((row) => stationInPolygon(row, item));
    return { polygon: item.name, ...stationStats(stations) };
  }).sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru'));
  return {
    success: true,
    city: resolvedCity,
    vendingsFile: vendings.name,
    polygonsDir: airDir,
    polygons: polygonFiles,
    selectedPolygon: selected,
    count: stats.length,
    stats,
  };
}

module.exports = { airPolygonsDir, buildAirPolygonStats, stationStats };
