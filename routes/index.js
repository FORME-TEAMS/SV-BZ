const express = require('express');
const router = express.Router();

const { isPublicApiRequest } = require('../config/accessRoutes');

function requireModule(moduleName) {
  return (req, res, next) => {
    if (!moduleName || isPublicApiRequest(req)) return next();
    if (canAccessModule(req.authUser, moduleName)) return next();
    return res.status(403).json({ error: 'Нет доступа к разделу' });
  };
}
const bookingsRouter = require('./bookings');
const salaryRouter = require('./salary');
const nrpRouter = require('./nrp');
const compensationsRouter = require('./compensations');
const redListRouter = require('./redList');
const settingsRouter = require('./settings');
const heatmapRouter = require('./heatmap');
const polygonStatsRouter = require('./polygonStats');
const polygonMachineFilterRouter = require('./polygonMachineFilter');
const tasksMapRouter = require('./tasksMap');
const airTasksMapRouter = require('./airTasksMap');
const airPolygonStatsRouter = require('./airPolygonStats');
const reportFormRouter = require('./reportForm');
const streetWorkersRouter = require('./streetWorkers');
const { canAccessModule } = require('../services/authService');

// New clients may use explicit franchisee fields; old city keys carry the same UUID.
router.use((req, _res, next) => {
  const query = req.query;
  const id = query.franchiseeId || query.franchisee_id;
  if (id) Object.defineProperty(req, 'query', { value: { ...query, city: id }, configurable: true });
  if (req.body?.franchiseeId || req.body?.franchisee_id) req.body.city = req.body.franchiseeId || req.body.franchisee_id;
  if (req.body?.franchiseeScope) req.body.cityScope = req.body.franchiseeScope;
  next();
});

router.get('/api/franchisees', (req, res) => {
  const { listFranchisees } = require('../services/franchiseDirectory');
  const { canAccessCity } = require('../services/authService');
  res.json({ franchisees: listFranchisees().filter((row) => row.isActive !== false && (!req.authUser || canAccessCity(req.authUser, row.id))) });
});

router.use('/api/bookings', requireModule('slots'), bookingsRouter);
router.use('/api/salary', requireModule('salary'), salaryRouter);
router.use('/api/nrp', requireModule('nrp'), nrpRouter);
router.use('/api/compensations', requireModule('compensations'), compensationsRouter);
router.use('/api/red-list', requireModule('redList'), redListRouter);
router.use('/api/settings', settingsRouter);
router.use('/api/heatmap', requireModule('heatmap'), heatmapRouter);
router.use('/api/polygon-stats', requireModule('heatmap'), polygonStatsRouter);
router.use('/api/polygon-machine-filter', requireModule('heatmap'), polygonMachineFilterRouter);
router.use('/api/tasks-map', requireModule('heatmap'), tasksMapRouter);
router.use('/api/air-tasks-map', requireModule('heatmap'), airTasksMapRouter);
router.use('/api/air-polygon-stats', requireModule('heatmap'), airPolygonStatsRouter);
router.use('/api/street-workers', requireModule('heatmap'), streetWorkersRouter);
router.use('/api/public/vending', require('./vendingUpload'));
router.use('/api', reportFormRouter);

router._private = { isPublicApiRoute: isPublicApiRequest };

module.exports = router;

