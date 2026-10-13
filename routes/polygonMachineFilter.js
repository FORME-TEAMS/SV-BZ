const { franchiseeName } = require('../services/franchiseDirectory');
const express = require('express');
const multer = require('multer');
const { buildPolygonMachineFilter, listPolygonFiles } = require('../services/polygonMachineFilterService');
const authService = require('../services/authService');
const canAccessCity = authService.canAccessCity || (() => true);
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const { resolveCity } = require('../services/cityDirectory');
const { resolveCityDataDir, cityPolygonDir } = require('../services/polygonCityService');
const { logAudit } = require('../services/auditService');
const { recordCityScopeDenied } = require('../services/observability');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function requestedCity(req) {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(req.query.city || req.body?.city || scope[0] || '76663cd1-710b-490f-aabc-997660fee3f7');
  if (!canAccessCity(req.authUser, city)) {
    recordCityScopeDenied({ module: 'polygon-machine-filter', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: req.authUser?.login || req.authUser?.username || '' });
    const error = new Error('Нет доступа к выбранной франшизе');
    error.status = 403;
    throw error;
  }
  return city;
}

function cityScopeLabel(scope = []) {
  return Array.isArray(scope) && scope.length ? scope.map(franchiseeName).join(', ') : 'Все франшизы';
}

function polygonMachineFilterCityMeta(req, city = '') {
  const scope = city ? [city] : cityScopeForQuery(req.authUser);
  return { cityScope: scope, cityScopeLabel: cityScopeLabel(scope), cityFilter: city || '' };
}

function options(req) {
  const city = requestedCity(req);
  const dataDir = resolveCityDataDir(req.app.locals.polygonMachineFilterDataDir, city);
  return {
    city,
    dataDir,
    polygonsDir: cityPolygonDir(req.app.locals.polygonMachineFilterDataDir, req.app.locals.polygonMachineFilterPolygonsDir, city),
    cityMeta: polygonMachineFilterCityMeta(req, city)
  };
}

router.get('/polygons', (req, res) => {
  try { const opts = options(req); res.json({ city: opts.city, ...opts.cityMeta, polygons: listPolygonFiles(opts.polygonsDir) }); }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});

router.post('/filter', upload.single('file'), async (req, res) => {
  try {
    const selectedPolygons = Array.isArray(req.body?.polygons)
      ? req.body.polygons
      : String(req.body?.polygons || '').split(',').map((item) => item.trim()).filter(Boolean);
    const opts = options(req);
    const result = buildPolygonMachineFilter({ ...opts, selectedPolygons, uploadBuffer: req.file?.buffer, uploadFileName: req.file?.originalname || '' });
    const response = { ...result, ...opts.cityMeta };
    await logAudit({ entityType: 'polygon_machine_filter', entityId: opts.city || 'all', action: 'filter_csv', createdBy: req.authUser?.login || '', after: { ...opts.cityMeta, selectedPolygons, originalFileName: req.file?.originalname || '', uploadedCount: result.uploadedCount, matchedCount: result.matchedCount, filteredRowsCount: result.filteredRowsCount, outsidePolygonCount: result.outsidePolygonCount, missingInVendingsCount: result.missingInVendingsCount, invalidCoordinatesCount: result.invalidCoordinatesCount } });
    res.json(response);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

module.exports = router;

