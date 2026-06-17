const express = require('express');
const { getPool } = require('../services/db');
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { resolveCity } = require('../services/cityDirectory');
const { resolveCityDataDir } = require('../services/polygonCityService');
const { buildStreetWorkersView, addStreetWorkerMachine, DEFAULT_CITY } = require('../services/streetWorkersService');
const { logAudit } = require('../services/auditService');

const router = express.Router();

function cityScopeLabel(scope = []) { return Array.isArray(scope) && scope.length ? scope.join(', ') : 'Все города'; }
function allowedCity(req, rawCity = req.query.city || req.body?.city || '') {
  const scope = cityScopeForQuery(req.authUser);
  const city = resolveCity(rawCity || scope[0] || DEFAULT_CITY);
  if (!canAccessCity(req.authUser, city)) { const error = new Error('Нет доступа к выбранному городу'); error.status = 403; throw error; }
  return city;
}
function streetWorkersCityMeta(city) { return { cityScope: [city], cityScopeLabel: cityScopeLabel([city]), cityFilter: city }; }

router.get('/machines', async (req, res) => {
  try {
    const city = allowedCity(req);
    const pool = await getPool();
    const dataDir = resolveCityDataDir(req.app.locals.streetWorkersDataDir || `${process.cwd()}/data`, city);
    const view = await buildStreetWorkersView({ pool, city, dataDir });
    res.json({ success: true, ...streetWorkersCityMeta(city), ...view });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/machines', async (req, res) => {
  try {
    const city = allowedCity(req);
    const pool = await getPool();
    const displayNumber = await addStreetWorkerMachine(pool, { city, displayNumber: req.body?.displayNumber, createdBy: req.authUser?.login || '' });
    const dataDir = resolveCityDataDir(req.app.locals.streetWorkersDataDir || `${process.cwd()}/data`, city);
    const view = await buildStreetWorkersView({ pool, city, dataDir });
    await logAudit({ entityType: 'street_workers', entityId: `${city}:${displayNumber}`, action: 'add_machine', createdBy: req.authUser?.login || '', after: { ...streetWorkersCityMeta(city), displayNumber } });
    res.status(201).json({ success: true, added: displayNumber, ...streetWorkersCityMeta(city), ...view });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

module.exports = router;
