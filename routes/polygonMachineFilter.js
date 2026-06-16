const express = require('express');
const multer = require('multer');
const { buildPolygonMachineFilter, listPolygonFiles } = require('../services/polygonMachineFilterService');
const authService = require('../services/authService');
const canAccessCity = authService.canAccessCity || (() => true);
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const { resolveCity } = require('../services/cityDirectory');
const { resolveCityDataDir, cityPolygonDir } = require('../services/polygonCityService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function requestedCity(req) {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(req.query.city || req.body?.city || scope[0] || 'Москва');
  if (!canAccessCity(req.authUser, city)) { const error = new Error('Нет доступа к выбранному городу'); error.status = 403; throw error; }
  return city;
}

function options(req) {
  const city = requestedCity(req);
  const dataDir = resolveCityDataDir(req.app.locals.polygonMachineFilterDataDir, city);
  return {
    city,
    dataDir,
    polygonsDir: cityPolygonDir(req.app.locals.polygonMachineFilterDataDir, req.app.locals.polygonMachineFilterPolygonsDir, city)
  };
}

router.get('/polygons', (req, res) => {
  try { const opts = options(req); res.json({ city: opts.city, polygons: listPolygonFiles(opts.polygonsDir) }); }
  catch (error) { res.status(error.status || 500).json({ error: error.message }); }
});

router.post('/filter', upload.single('file'), (req, res) => {
  try {
    const selectedPolygons = Array.isArray(req.body?.polygons)
      ? req.body.polygons
      : String(req.body?.polygons || '').split(',').map((item) => item.trim()).filter(Boolean);
    const result = buildPolygonMachineFilter({ ...options(req), selectedPolygons, uploadBuffer: req.file?.buffer, uploadFileName: req.file?.originalname || '' });
    res.json(result);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

module.exports = router;
