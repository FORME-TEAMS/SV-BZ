const express = require('express');
const multer = require('multer');
const { buildAvailabilityMapFromBuffer, SLA_RULES } = require('../services/availabilityMapService');
const { listPolygonFiles } = require('../services/heatmapService');
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { listCities, resolveCity } = require('../services/cityDirectory');
const { cityPolygonDir } = require('../services/polygonCityService');
const { timeAsyncOperation, recordCityScopeDenied } = require('../services/observability');
const { logAudit } = require('../services/auditService');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 120 * 1024 * 1024 } });
const DATA_DIR = `${process.cwd()}/data`;

router.get('/criteria', (_req, res) => {
  res.json({ rules: SLA_RULES });
});

function allowedCities(req) {
  const scope = cityScopeForQuery(req.authUser);
  const names = scope.length ? scope : listCities().filter((city) => city.isActive !== false).map((city) => city.name);
  return names.filter((city) => canAccessCity(req.authUser, city));
}

function requestedCity(req, rawCity = req.query.city || req.body?.city || '') {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(rawCity || scope[0] || allowedCities(req)[0] || 'Москва');
  if (!canAccessCity(req.authUser, city)) {
    recordCityScopeDenied({ module: 'availability-map', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: req.authUser?.login || req.authUser?.username || '' });
    const error = new Error('Нет доступа к выбранному городу');
    error.status = 403;
    throw error;
  }
  return city;
}

function availabilityCityMeta(selected = {}) {
  const scope = Array.isArray(selected.allowedCities) ? selected.allowedCities : [];
  return buildCityMeta({ scope, cityFilter: selected.allCities ? '' : selected.city || '', allCitiesLabel: selected.allCities ? 'Все доступные города' : 'Все города' });
}

function requestedCitySelection(req) {
  const rawCity = req.query.city || req.body?.city || '';
  if (rawCity) {
    const city = requestedCity(req, rawCity);
    return {
      city,
      allCities: false,
      allowedCities: [city],
      polygonsDir: cityPolygonDir(DATA_DIR, `${DATA_DIR}/polygons`, city)
    };
  }
  const cities = allowedCities(req);
  if (cities.length === 1) {
    const city = requestedCity(req, cities[0]);
    return {
      city,
      allCities: false,
      allowedCities: [city],
      polygonsDir: cityPolygonDir(DATA_DIR, `${DATA_DIR}/polygons`, city)
    };
  }
  return {
    city: '',
    allCities: true,
    allowedCities: cityScopeForQuery(req.authUser),
    polygonsDir: '',
    cities
  };
}

router.get('/polygons', (req, res) => {
  try {
    const selected = requestedCitySelection(req);
    const cityMeta = availabilityCityMeta(selected);
    if (!selected.allCities) return res.json({ city: selected.city, cities: allowedCities(req), allCities: false, ...cityMeta, polygons: listPolygonFiles(selected.polygonsDir) });
    res.json({ city: '', cities: selected.cities || allowedCities(req), allCities: true, ...cityMeta, polygons: [] });
  }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});

router.post('/preview', upload.single('file'), async (req, res) => {
  try {
    return await timeAsyncOperation('availability_map.preview', async () => {
  if (!req.file?.buffer) return res.status(400).json({ error: 'Прикрепите CSV/XLS-export файл' });
  const selected = requestedCitySelection(req);
  if (selected.allCities && req.body?.polygon) return res.status(400).json({ error: 'Для фильтра по полигону выберите конкретный город' });
  const debug = String(req.body?.debug || '').toLowerCase() === 'true';
  const cityMeta = availabilityCityMeta(selected);
  const data = buildAvailabilityMapFromBuffer(req.file.buffer, { allowedCities: selected.allowedCities, polygon: String(req.body?.polygon || ''), polygonsDir: selected.polygonsDir, debug });
  if (!data.success) {
    return res.status(400).json({ error: `Не найдены колонки: ${data.missingColumns.join(', ')}`, ...data });
  }
  await logAudit({ entityType: 'availability_map', entityId: 'preview', action: 'preview_upload', createdBy: req.authUser?.login || '', after: { fileName: req.file.originalname || 'upload.csv', selectedCity: selected.city, allCities: selected.allCities, ...cityMeta, cityStats: data.cityStats, parsedPoints: data.parsedPoints } });
  return res.json({ ...data, fileName: req.file.originalname || 'upload.csv', selectedCity: selected.city, allCities: selected.allCities, ...cityMeta });
    }, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;
