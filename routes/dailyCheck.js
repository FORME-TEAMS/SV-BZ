const express = require('express');
const {
  collectDailyCheck,
  getDailyCheckConfig,
  getDailyCheckReport,
  listPolygonFiles,
  saveDailyCheckConfig
} = require('../services/dailyCheckService');
const authService = require('../services/authService');
const canAccessCity = authService.canAccessCity || (() => true);
const cityScopeForQuery = authService.cityScopeForQuery || (() => []);
const { resolveCity } = require('../services/cityDirectory');
const { resolveCityDataDir, cityPolygonDir, cityScopedJsonPath } = require('../services/polygonCityService');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');
const { recordCityScopeDenied } = require('../services/observability');

const router = express.Router();

function requestedCity(req) {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(req.query.city || req.body?.city || scope[0] || 'Москва');
  if (!canAccessCity(req.authUser, city)) {
    recordCityScopeDenied({ module: 'daily-check', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: req.authUser?.login || req.authUser?.username || '' });
    const error = new Error('Нет доступа к выбранному городу');
    error.status = 403;
    throw error;
  }
  return city;
}

function dailyCheckCityMeta(req, city = '') {
  const scope = city ? [city] : cityScopeForQuery(req.authUser);
  return buildCityMeta({ scope, cityFilter: city || '', allCitiesLabel: 'Все города' });
}

function dailyCheckOptions(req) {
  const city = requestedCity(req);
  const dataDir = resolveCityDataDir(req.app.locals.dailyCheckDataDir, city);
  return {
    city,
    dataDir,
    polygonsDir: cityPolygonDir(req.app.locals.dailyCheckDataDir, req.app.locals.dailyCheckPolygonsDir, city),
    statePath: cityScopedJsonPath(req.app.locals.dailyCheckStatePath, req.app.locals.dailyCheckDataDir, city),
    configPath: cityScopedJsonPath(req.app.locals.dailyCheckConfigPath, req.app.locals.dailyCheckDataDir, city),
    cityMeta: dailyCheckCityMeta(req, city)
  };
}

router.get('/polygons', (req, res) => {
  try {
    const opts = dailyCheckOptions(req);
    res.json({ city: opts.city, ...opts.cityMeta, polygons: listPolygonFiles(opts.polygonsDir, opts.dataDir) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/config', (req, res) => {
  try {
    const opts = dailyCheckOptions(req);
    res.json({
      config: getDailyCheckConfig(opts.configPath),
      city: opts.city,
      ...opts.cityMeta,
      polygons: listPolygonFiles(opts.polygonsDir, opts.dataDir)
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.put('/config', (req, res) => {
  try {
    const body = req.body || {};
    const selectedPolygons = Array.isArray(body.selectedPolygons) ? body.selectedPolygons : [];
    const opts = dailyCheckOptions(req);
    res.json({ success: true, city: opts.city, ...opts.cityMeta, config: saveDailyCheckConfig({ selectedPolygons, active: body.active !== false }, opts.configPath) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.get('/report', (req, res) => {
  try {
    const opts = dailyCheckOptions(req);
    res.json({ ...getDailyCheckReport(opts), ...opts.cityMeta });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/collect', async (req, res) => {
  try {
    const opts = dailyCheckOptions(req);
    const result = await collectDailyCheck(opts);
    res.json({ success: true, ...opts.cityMeta, result: { ...result, ...opts.cityMeta } });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

module.exports = router;
