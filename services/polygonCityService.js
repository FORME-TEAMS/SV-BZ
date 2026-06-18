const fs = require('fs');
const path = require('path');
const { listCities, resolveCity, cityKey } = require('./cityDirectory');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
const CITY_DIR_ALIASES = new Map([
  ['москва', 'msk'],
  ['санкт-петербург', 'spb'],
  ['сочи', 'sochi']
]);
const KNOWN_CITY_DIR_CODES = new Set(CITY_DIR_ALIASES.values());

function polygonCityCode(city = '') {
  const resolved = resolveCity(city || 'Москва');
  const normalized = cityKey(resolved);
  const configured = listCities().find((item) => cityKey(item.name) === normalized);
  return CITY_DIR_ALIASES.get(normalized) || String(configured?.key || normalized).replace(/[^a-zа-я0-9]+/gi, '-');
}

function normalizePolygonFileName(name = '') {
  const base = path.basename(String(name || '').trim());
  if (!base) throw new Error('Укажите название полигона');
  return /\.geojson$/i.test(base) ? base : `${base}.geojson`;
}

function resolveCityDataDir(dataDir = DEFAULT_DATA_DIR, city = '') {
  const code = polygonCityCode(city);
  const baseName = path.basename(dataDir);
  if (baseName === code) return dataDir;
  const rootDir = KNOWN_CITY_DIR_CODES.has(baseName) ? path.dirname(dataDir) : dataDir;
  return path.join(rootDir, code);
}

function cityScopedJsonPath(filePath, dataDir = DEFAULT_DATA_DIR, city = '') {
  return path.join(resolveCityDataDir(dataDir, city), path.basename(filePath));
}

function ensureCityPolygonDir(dataDir = DEFAULT_DATA_DIR, city = '') {
  const dir = path.join(resolveCityDataDir(dataDir, city), 'polygons');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cityPolygonDir(dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR, city = '') {
  const nested = path.join(resolveCityDataDir(dataDir, city), 'polygons');
  if (fs.existsSync(nested)) return nested;
  const legacyNested = path.join(polygonsDir, polygonCityCode(city));
  if (fs.existsSync(legacyNested)) return legacyNested;
  return nested;
}

function listGeoJsonFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => /\.geojson$/i.test(name)).sort((a, b) => a.localeCompare(b, 'ru'));
}

function parseGeoJson(raw) {
  let parsed;
  try { parsed = JSON.parse(String(raw || '')); } catch (error) { throw new Error('GeoJSON должен быть валидным JSON'); }
  const feature = parsed.type === 'FeatureCollection' ? (parsed.features || [])[0] : (parsed.type === 'Feature' ? parsed : null);
  const geometry = feature?.geometry || parsed.geometry;
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) throw new Error('GeoJSON должен содержать Polygon или MultiPolygon');
  return parsed;
}

function adminCityPolygonDir(dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR, city = '') {
  const nested = path.join(resolveCityDataDir(dataDir, city), 'polygons');
  const legacyNested = path.join(polygonsDir, polygonCityCode(city));
  return fs.existsSync(nested) ? nested : (fs.existsSync(legacyNested) ? legacyNested : nested);
}

function listPolygonCityAdmin({ dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR } = {}) {
  const rootPolygons = listGeoJsonFiles(polygonsDir);
  const cities = listCities().filter((city) => city.isActive !== false).map((city) => {
    const dir = adminCityPolygonDir(dataDir, polygonsDir, city.name);
    return { ...city, code: polygonCityCode(city.name), polygonsDir: dir, polygons: listGeoJsonFiles(dir) };
  });
  const assigned = new Set(cities.flatMap((city) => city.polygons));
  return {
    rootPolygons,
    unassignedPolygons: rootPolygons.filter((name) => !assigned.has(name)),
    cities
  };
}

function assignPolygonToCity({ polygon = '', city = '', dataDir = DEFAULT_DATA_DIR, polygonsDir = DEFAULT_POLYGONS_DIR } = {}) {
  const resolvedCity = resolveCity(city);
  if (!resolvedCity) throw new Error('Выберите город полигона');
  const fileName = normalizePolygonFileName(polygon);
  const sourceCandidates = [
    path.join(polygonsDir, fileName),
    ...listCities().map((item) => path.join(dataDir, polygonCityCode(item.name), 'polygons', fileName))
  ];
  const source = sourceCandidates.find((candidate) => fs.existsSync(candidate));
  if (!source) throw new Error('Полигон не найден');
  const targetDir = ensureCityPolygonDir(dataDir, resolvedCity);
  const target = path.join(targetDir, fileName);
  fs.copyFileSync(source, target);
  return { city: resolvedCity, cityCode: polygonCityCode(resolvedCity), polygon: fileName, target };
}

function savePolygonForCity({ name = '', city = '', geojson = '', dataDir = DEFAULT_DATA_DIR } = {}) {
  const resolvedCity = resolveCity(city);
  if (!resolvedCity) throw new Error('Выберите город полигона');
  const fileName = normalizePolygonFileName(name);
  const parsed = parseGeoJson(geojson);
  const targetDir = ensureCityPolygonDir(dataDir, resolvedCity);
  const target = path.join(targetDir, fileName);
  fs.writeFileSync(target, `${JSON.stringify(parsed, null, 2)}\n`);
  return { city: resolvedCity, cityCode: polygonCityCode(resolvedCity), polygon: fileName, target };
}

module.exports = {
  polygonCityCode,
  resolveCityDataDir,
  cityScopedJsonPath,
  normalizePolygonFileName,
  cityPolygonDir,
  ensureCityPolygonDir,
  adminCityPolygonDir,
  listPolygonCityAdmin,
  assignPolygonToCity,
  savePolygonForCity
};
