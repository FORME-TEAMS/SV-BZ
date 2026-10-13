const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { listCities, resolveCity, cityFolderCode } = require('./cityDirectory');

const DEFAULT_DATA_DIR = path.join(__dirname, '../data');
const DEFAULT_POLYGONS_DIR = path.join(DEFAULT_DATA_DIR, 'polygons');
function knownCityDirCodes() {
  return new Set(listCities().map((city) => city.folderCode).filter(Boolean));
}

function polygonCityCode(city = '') {
  return cityFolderCode(resolveCity(city || '76663cd1-710b-490f-aabc-997660fee3f7'));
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
  const rootDir = knownCityDirCodes().has(baseName) ? path.dirname(dataDir) : dataDir;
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
  const geometry = feature?.geometry || parsed.geometry || (['Polygon', 'MultiPolygon'].includes(parsed.type) ? parsed : null);
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) throw new Error('GeoJSON должен содержать Polygon или MultiPolygon');
  return parsed;
}


function flattenPolygonRings(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return geometry.coordinates || [];
  if (geometry.type === 'MultiPolygon') return (geometry.coordinates || []).flat();
  return [];
}

function coordinatePairsFromRing(ring = []) {
  return (Array.isArray(ring) ? ring : []).filter((point) => Array.isArray(point) && point.length >= 2);
}

function sameCoordinatePair(a = [], b = []) {
  return Number(a[0]) === Number(b[0]) && Number(a[1]) === Number(b[1]);
}

function analyzeGeoJson(raw) {
  const parsed = parseGeoJson(raw);
  const features = parsed.type === 'FeatureCollection' ? (parsed.features || []) : [parsed.type === 'Feature' ? parsed : { type: 'Feature', geometry: parsed.geometry || parsed, properties: {} }];
  const errors = [];
  let pointCount = 0;
  let ringCount = 0;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  features.forEach((feature, featureIndex) => {
    const geometry = feature?.geometry || feature;
    if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)) {
      errors.push(`feature ${featureIndex + 1}: нужен Polygon или MultiPolygon`);
      return;
    }
    flattenPolygonRings(geometry).forEach((ring, ringIndex) => {
      ringCount += 1;
      const pairs = coordinatePairsFromRing(ring);
      pointCount += pairs.length;
      if (pairs.length < 4) errors.push(`feature ${featureIndex + 1}, ring ${ringIndex + 1}: минимум 4 точки`);
      if (pairs.length && !sameCoordinatePair(pairs[0], pairs[pairs.length - 1])) errors.push(`feature ${featureIndex + 1}, ring ${ringIndex + 1}: кольцо не замкнуто`);
      pairs.forEach((point, pointIndex) => {
        const lon = Number(point[0]);
        const lat = Number(point[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
          errors.push(`feature ${featureIndex + 1}, ring ${ringIndex + 1}, point ${pointIndex + 1}: координаты должны быть числами`);
          return;
        }
        if (lon < -180 || lon > 180 || lat < -90 || lat > 90) errors.push(`feature ${featureIndex + 1}, ring ${ringIndex + 1}, point ${pointIndex + 1}: координаты вне допустимого диапазона`);
        minLon = Math.min(minLon, lon); minLat = Math.min(minLat, lat); maxLon = Math.max(maxLon, lon); maxLat = Math.max(maxLat, lat);
      });
    });
  });

  return {
    valid: errors.length === 0,
    errors,
    type: parsed.type,
    geometryTypes: Array.from(new Set(features.map((feature) => (feature?.geometry || feature)?.type).filter(Boolean))),
    featureCount: features.length,
    ringCount,
    pointCount,
    bbox: Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null,
    hash: crypto.createHash('sha256').update(String(raw || '')).digest('hex')
  };
}

function archiveExistingPolygon(target, archiveRoot) {
  if (!fs.existsSync(target)) return null;
  const archiveDir = path.join(archiveRoot, '.archive');
  fs.mkdirSync(archiveDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const archivePath = path.join(archiveDir, `${path.basename(target)}.${stamp}.bak`);
  fs.copyFileSync(target, archivePath);
  return archivePath;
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
  if (!resolvedCity) throw new Error('Выберите франшизу полигона');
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
  if (!resolvedCity) throw new Error('Выберите франшизу полигона');
  const fileName = normalizePolygonFileName(name);
  const analysis = analyzeGeoJson(geojson);
  if (!analysis.valid) throw new Error(`GeoJSON не прошёл проверку: ${analysis.errors.join('; ')}`);
  const parsed = parseGeoJson(geojson);
  const targetDir = ensureCityPolygonDir(dataDir, resolvedCity);
  const target = path.join(targetDir, fileName);
  const archivePath = archiveExistingPolygon(target, targetDir);
  fs.writeFileSync(target, `${JSON.stringify(parsed, null, 2)}\n`);
  return { city: resolvedCity, cityCode: polygonCityCode(resolvedCity), polygon: fileName, target, archivePath, hash: analysis.hash, bbox: analysis.bbox, featureCount: analysis.featureCount, pointCount: analysis.pointCount };
}

function rollbackPolygonForCity({ name = '', city = '', archivePath = '', dataDir = DEFAULT_DATA_DIR } = {}) {
  const resolvedCity = resolveCity(city);
  if (!resolvedCity) throw new Error('Выберите франшизу полигона');
  const fileName = normalizePolygonFileName(name);
  const targetDir = ensureCityPolygonDir(dataDir, resolvedCity);
  const source = path.resolve(String(archivePath || ''));
  const archiveDir = path.resolve(path.join(targetDir, '.archive'));
  if (!source.startsWith(`${archiveDir}${path.sep}`) || !fs.existsSync(source)) throw new Error('Архив GeoJSON не найден');
  const target = path.join(targetDir, fileName);
  const rollbackArchivePath = archiveExistingPolygon(target, targetDir);
  fs.copyFileSync(source, target);
  return { city: resolvedCity, cityCode: polygonCityCode(resolvedCity), polygon: fileName, target, source, rollbackArchivePath };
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
  analyzeGeoJson,
  rollbackPolygonForCity,
  savePolygonForCity
};

