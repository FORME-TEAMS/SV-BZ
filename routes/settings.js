const express = require('express');
const { listUsers, createUser, updateUser, canManageUsers, ROLES, PERMISSIONS, ROLE_PERMISSIONS } = require('../services/authService');
const { getSalarySettings, updateSalarySettings } = require('../services/salarySettings');
const { listAuditLogs, logAudit } = require('../services/auditService');
const { MODULES } = require('../config/modules');
const { validateUserPayload } = require('../services/requestValidation');
const { listCities } = require('../services/cityDirectory');
const { listPolygonCityAdmin, assignPolygonToCity, savePolygonForCity } = require('../services/polygonCityService');

const router = express.Router();

function requireAdmin(req, res, next) {
  if (!canManageUsers(req.authUser)) {
    return res.status(403).json({ error: 'Недостаточно прав: нужны права администратора' });
  }
  return next();
}

router.use(requireAdmin);

router.get('/users', async (req, res) => {
  try {
    res.json({ users: await listUsers(), roles: ROLES, permissions: PERMISSIONS, rolePermissions: ROLE_PERMISSIONS, modules: MODULES, cities: listCities() });
  } catch (error) {
    console.error('❌ Error in GET /api/settings/users:', error.message);
    res.status(500).json({ error: error.message });
  }
});

router.get('/cities', async (_req, res) => {
  res.json({ cities: listCities() });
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
