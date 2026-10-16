const express = require('express');
const fs = require('fs');
const multer = require('multer');
const path = require('path');
const { listUsers, createUser, updateUser, canManageUsers, ROLES, PERMISSIONS, ROLE_PERMISSIONS } = require('../services/authService');
const { getSalarySettings, updateSalarySettings } = require('../services/salarySettings');
const { listAuditLogs, logAudit } = require('../services/auditService');
const { MODULES } = require('../config/modules');
const { validateUserPayload } = require('../services/requestValidation');
const { listCities, addCity, updateCity, setCityActive } = require('../services/cityDirectory');
const { listPolygonCityAdmin, assignPolygonToCity, savePolygonForCity, rollbackPolygonForCity, analyzeGeoJson, ensureCityPolygonDir, adminCityPolygonDir } = require('../services/polygonCityService');
const { vendingsIndexDiagnostics, rebuildVendingsIndex } = require('../services/vendingsIndexService');
const { listMarkerLayers, saveMarkerLayers } = require('../services/polygonMapLayers');
const { getObservabilitySnapshot } = require('../services/observability');
const { readCompensationSettingsAsync: readCompensationSettings, saveCompensationSettingsAsync: saveCompensationSettings } = require('../services/compensationSettings');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const router = express.Router();

function requireAdmin(req, res, next) {
  if (!canManageUsers(req.authUser)) {
    return res.status(403).json({ error: 'Недостаточно прав: нужны права администратора' });
  }
  return next();
}

router.use(requireAdmin);
router.get('/system-metrics', (_req, res) => res.set('Cache-Control', 'no-store').json({ ...getObservabilitySnapshot(), browserAlerts: require('../services/clientTelemetry').alerts() }));

router.get('/users', async (req, res) => {
  try {
    res.json({ users: await listUsers(), roles: ROLES, permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS, modules: MODULES, cities: settingsCities(req) });
  } catch (error) {
    console.error('❌ Error in GET /api/settings/users:', error.message);
    res.status(500).json({ error: error.message });
  }
});

function settingsCities(req) {
  return listCities().map((city) => ({
    ...city,
    polygonsDir: adminCityPolygonDir(req.app.locals.polygonStatsDataDir, req.app.locals.polygonStatsPolygonsDir, city.name)
  }));
}

router.get('/cities', async (req, res) => {
  res.json({ cities: settingsCities(req) });
});

router.post('/cities', async (req, res) => {
  try {
    const city = addCity(req.body || {}, { createdBy: req.authUser?.login });
    const polygonsDir = ensureCityPolygonDir(req.app.locals.polygonStatsDataDir, city.name);
    await logAudit({ entityType: 'city', entityId: city.name, action: 'create', createdBy: req.authUser?.login, after: { ...city, polygonsDir } });
    res.status(201).json({ success: true, city: { ...city, polygonsDir }, cities: settingsCities(req) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

function cityByIdentifier(req, identifier = '') {
  const needle = String(identifier || '').trim().toLowerCase();
  return settingsCities(req).find((city) => [city.name, city.key, city.folderCode].some((value) => String(value || '').trim().toLowerCase() === needle));
}


function cityScopeDeniedDiagnostics(cityName = '') {
  const snapshot = getObservabilitySnapshot();
  const city = String(cityName || '').trim();
  const byTarget = {};
  const byModule = {};
  Object.entries(snapshot.cityScopeDeniedByTarget || {}).forEach(([key, count]) => {
    const [module = 'unknown', route = 'unknown', deniedCity = 'unknown'] = key.split('|');
    if (city && deniedCity !== city) return;
    byTarget[key] = count;
    byModule[module] = (byModule[module] || 0) + Number(count || 0);
  });
  return { total: Object.values(byTarget).reduce((sum, count) => sum + Number(count || 0), 0), byModule, byTarget };
}

function cityDiagnostics(req, identifier = '') {
  const city = cityByIdentifier(req, identifier);
  if (!city) throw new Error('Франшиза не найден');
  const dataRoot = req.app.locals.polygonStatsDataDir;
  const dataDir = path.join(dataRoot, city.folderCode);
  const polygonsDir = adminCityPolygonDir(dataRoot, req.app.locals.polygonStatsPolygonsDir, city.name);
  const vendingsFiles = fs.existsSync(dataRoot)
    ? fs.readdirSync(dataRoot).filter((name) => /^vendings(?: \(\d+\))?\.csv$/i.test(name)).sort((a, b) => a.localeCompare(b, 'ru'))
    : [];
  const polygonFiles = fs.existsSync(polygonsDir)
    ? fs.readdirSync(polygonsDir).filter((name) => /\.geojson$/i.test(name)).sort((a, b) => a.localeCompare(b, 'ru'))
    : [];
  const warnings = [];
  if (!fs.existsSync(dataDir)) warnings.push('Папка данных франшизы ещё не создана');
  if (!polygonFiles.length) warnings.push('Нет GeoJSON-полигонов для франшизы');
  if (!vendingsFiles.length) warnings.push('Единый vendings.csv не найден в data');
  return {
    city,
    paths: {
      dataDir,
      polygonsDir,
      vendingsDir: dataRoot,
      historyPath: req.app.locals.polygonStatsHistoryPath,
      monthlyPath: req.app.locals.polygonStatsMonthlyAveragesPath
    },
    files: {
      dataDirExists: fs.existsSync(dataDir),
      polygonsDirExists: fs.existsSync(polygonsDir),
      polygonsCount: polygonFiles.length,
      polygons: polygonFiles,
      vendingsExists: vendingsFiles.length > 0,
      vendingsFiles,
      historyExists: Boolean(req.app.locals.polygonStatsHistoryPath && fs.existsSync(req.app.locals.polygonStatsHistoryPath)),
      monthlyExists: Boolean(req.app.locals.polygonStatsMonthlyAveragesPath && fs.existsSync(req.app.locals.polygonStatsMonthlyAveragesPath))
    },
    modules: city.modules || {},
    observability: { cityScopeDenied: cityScopeDeniedDiagnostics(city.name) },
    warnings
  };
}



function settingsDataDir(req) {
  return req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
}


router.get('/compensations', async (req, res) => {
  try {
    res.json(await readCompensationSettings(settingsDataDir(req)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/compensations', async (req, res) => {
  try {
    const before = await readCompensationSettings(settingsDataDir(req));
    const settings = await saveCompensationSettings(settingsDataDir(req), req.body || {});
    await logAudit({ entityType: 'compensations_settings', entityId: 'settings', action: 'update', createdBy: req.authUser?.login, before, after: settings });
    res.json({ success: true, ...settings });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/polygon-map-layers', async (req, res) => {
  try {
    res.json({ layers: listMarkerLayers(settingsDataDir(req), { includeDisabled: true }) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/polygon-map-layers', async (req, res) => {
  try {
    const before = listMarkerLayers(settingsDataDir(req), { includeDisabled: true });
    const layers = saveMarkerLayers(settingsDataDir(req), req.body?.layers || []);
    await logAudit({ entityType: 'polygon_map_layers', entityId: 'settings', action: 'update', createdBy: req.authUser?.login, before, after: layers });
    res.json({ success: true, layers });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/vendings/diagnostics', async (req, res) => {
  try {
    res.json(vendingsIndexDiagnostics(req.app.locals.polygonStatsDataDir));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/vendings/rebuild-index', async (req, res) => {
  try {
    const index = rebuildVendingsIndex(req.app.locals.polygonStatsDataDir);
    await logAudit({ entityType: 'vendings', entityId: index.metadata.sourceFile || 'vendings.csv', action: 'rebuild_index', createdBy: req.authUser?.login, after: index.metadata });
    res.json({ success: true, index: index.metadata });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/cities/:city/diagnostics', async (req, res) => {
  try {
    res.json(cityDiagnostics(req, req.params.city));
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

router.put('/cities/:key', async (req, res) => {
  try {
    const city = updateCity(req.params.key, { ...(req.body || {}), updatedBy: req.authUser?.login }, { dataDir: req.app.locals.polygonStatsDataDir });
    const polygonsDir = ensureCityPolygonDir(req.app.locals.polygonStatsDataDir, city.name);
    await logAudit({ entityType: 'city', entityId: city.name, action: 'update', createdBy: req.authUser?.login, after: { ...city, polygonsDir } });
    res.json({ success: true, city: { ...city, polygonsDir }, cities: settingsCities(req) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.patch('/cities/:key/status', async (req, res) => {
  try {
    const city = setCityActive(req.params.key, req.body?.isActive !== false, { updatedBy: req.authUser?.login });
    const polygonsDir = adminCityPolygonDir(req.app.locals.polygonStatsDataDir, req.app.locals.polygonStatsPolygonsDir, city.name);
    await logAudit({ entityType: 'city', entityId: city.name, action: city.isActive ? 'enable' : 'disable', createdBy: req.authUser?.login, after: { ...city, polygonsDir } });
    res.json({ success: true, city: { ...city, polygonsDir }, cities: settingsCities(req) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});


function polygonAdminOptions(req) {
  return {
    dataDir: req.app.locals.polygonStatsDataDir,
    polygonsDir: req.app.locals.polygonStatsPolygonsDir
  };
}

router.get('/polygon-cities', async (req, res) => {
  try {
    res.json(listPolygonCityAdmin(polygonAdminOptions(req)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});


router.post('/polygon-cities/preview', upload.single('geojsonFile'), async (req, res) => {
  try {
    const geojson = req.file?.buffer ? req.file.buffer.toString('utf8') : String(req.body?.geojson || '');
    if (!geojson) throw new Error('Прикрепите GeoJSON файл');
    res.json({ success: true, preview: analyzeGeoJson(geojson) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/polygon-cities/rollback', async (req, res) => {
  try {
    const result = rollbackPolygonForCity({ ...(req.body || {}), dataDir: req.app.locals.polygonStatsDataDir });
    await logAudit({ entityType: 'polygon_city', entityId: result.polygon, action: 'rollback', createdBy: req.authUser?.login, after: result });
    res.json({ success: true, result });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/polygon-cities/assign', async (req, res) => {
  try {
    const result = assignPolygonToCity({ ...(req.body || {}), ...polygonAdminOptions(req) });
    await logAudit({ entityType: 'polygon_city', entityId: result.polygon, action: 'assign', createdBy: req.authUser?.login, after: result });
    res.json({ success: true, result });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/polygon-cities', async (req, res) => {
  try {
    const result = savePolygonForCity({ ...(req.body || {}), dataDir: req.app.locals.polygonStatsDataDir });
    await logAudit({ entityType: 'polygon_city', entityId: result.polygon, action: 'create', createdBy: req.authUser?.login, after: result });
    res.status(201).json({ success: true, result });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/polygon-cities/upload', upload.single('geojsonFile'), async (req, res) => {
  try {
    if (!req.file?.buffer) throw new Error('Прикрепите GeoJSON файл');
    const result = savePolygonForCity({
      name: req.body?.name || req.file.originalname,
      city: req.body?.city,
      geojson: req.file.buffer.toString('utf8'),
      dataDir: req.app.locals.polygonStatsDataDir
    });
    await logAudit({ entityType: 'polygon_city', entityId: result.polygon, action: 'upload', createdBy: req.authUser?.login, after: result });
    res.status(201).json({ success: true, result });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/users', async (req, res) => {
  try {
    const check = validateUserPayload(req.body || {}, true);
    if (!check.valid) return res.status(400).json({ error: check.errors.join('; ') });
    const user = await createUser(req.body || {});
    await logAudit({ entityType: 'user', entityId: user.id, action: 'create', createdBy: req.authUser?.login, after: user });
    res.status(201).json({ success: true, user });
  } catch (error) {
    console.error('❌ Error in POST /api/settings/users:', error.message);
    res.status(400).json({ error: error.message });
  }
});

router.put('/users/:id', async (req, res) => {
  try {
    const before = (await listUsers()).find((user) => String(user.id) === String(req.params.id));
    const check = validateUserPayload(req.body || {}, false);
    if (!check.valid) return res.status(400).json({ error: check.errors.join('; ') });
    const user = await updateUser(req.params.id, req.body || {}, req.authUser);
    await logAudit({ entityType: 'user', entityId: user.id, action: 'update', createdBy: req.authUser?.login, before, after: user });
    res.json({ success: true, user });
  } catch (error) {
    console.error('❌ Error in PUT /api/settings/users/:id:', error.message);
    res.status(400).json({ error: error.message });
  }
});

router.get('/salary-settings', async (req, res) => {
  try {
    res.json({ settings: await getSalarySettings() });
  } catch (error) {
    console.error('❌ Error in GET /api/settings/salary-settings:', error.message);
    res.status(500).json({ error: error.message });
  }
});

router.put('/salary-settings', async (req, res) => {
  try {
    const before = await getSalarySettings();
    const settings = await updateSalarySettings(req.body || {});
    await logAudit({ entityType: 'salary_settings', entityId: '1', action: 'update', createdBy: req.authUser?.login, before, after: settings });
    res.json({ success: true, settings });
  } catch (error) {
    console.error('❌ Error in PUT /api/settings/salary-settings:', error.message);
    res.status(400).json({ error: error.message });
  }
});

router.get('/audit', async (req, res) => {
  try {
    res.json({ logs: await listAuditLogs(req.query.limit) });
  } catch (error) {
    console.error('❌ Error in GET /api/settings/audit:', error.message);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;

