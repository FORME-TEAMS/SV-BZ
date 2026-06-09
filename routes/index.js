const express = require('express');
const router = express.Router();

function isPublicApiRoute(req) {
  const pathname = `${req.baseUrl || ''}${req.path || ''}`;
  return pathname.startsWith('/api/public/report-form')
    || pathname.startsWith('/api/public/location-bookings')
    || pathname === '/api/polygon-stats/public-map';
}

function requireModule(moduleName) {
  return (req, res, next) => {
    if (!moduleName || isPublicApiRoute(req)) return next();
    if (canAccessModule(req.authUser, moduleName)) return next();
    return res.status(403).json({ error: 'Нет доступа к разделу' });
  };
}
const bookingsRouter = require('./bookings');
const salaryRouter = require('./salary');
const nrpRouter = require('./nrp');
const tasksRouter = require('./tasks');
const compensationsRouter = require('./compensations');
const redListRouter = require('./redList');
const consumablesRouter = require('./consumables');
const settingsRouter = require('./settings');
const heatmapRouter = require('./heatmap');
const availabilityMapRouter = require('./availabilityMap');
const polygonStatsRouter = require('./polygonStats');
const dailyCheckRouter = require('./dailyCheck');
const polygonMachineFilterRouter = require('./polygonMachineFilter');
const reportFormRouter = require('./reportForm');
const locationBookingsRouter = require('./locationBookings');
const { canAccessModule } = require('../services/authService');

router.use('/api/bookings', requireModule('slots'), bookingsRouter);
router.use('/api', locationBookingsRouter);
router.use('/api/salary', requireModule('salary'), salaryRouter);
router.use('/api/nrp', requireModule('nrp'), nrpRouter);
router.use('/api/tasks', requireModule('slots'), tasksRouter);
router.use('/api/compensations', requireModule('compensations'), compensationsRouter);
router.use('/api/red-list', requireModule('redList'), redListRouter);
router.use('/api/consumables', requireModule('consumables'), consumablesRouter);
router.use('/api/settings', settingsRouter);
router.use('/api/heatmap', requireModule('heatmap'), heatmapRouter);
router.use('/api/availability-map', requireModule('heatmap'), availabilityMapRouter);
router.use('/api/polygon-stats', requireModule('heatmap'), polygonStatsRouter);
router.use('/api/daily-check', requireModule('heatmap'), dailyCheckRouter);
router.use('/api/polygon-machine-filter', requireModule('heatmap'), polygonMachineFilterRouter);
router.use('/api', reportFormRouter);

router._private = { isPublicApiRoute };

module.exports = router;
