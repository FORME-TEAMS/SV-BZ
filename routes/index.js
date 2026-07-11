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
const supervisorChecksRouter = require('./supervisorChecks');
const scheduleGeneratorRouter = require('./scheduleGenerator');
const { canAccessModule } = require('../services/authService');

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
router.use('/api/supervisor-checks', requireModule('slots'), supervisorChecksRouter);
router.use('/api/schedule-generator', requireModule('slots'), scheduleGeneratorRouter);
router.use('/api', reportFormRouter);

router._private = { isPublicApiRoute: isPublicApiRequest };

module.exports = router;
