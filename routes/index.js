const express = require('express');
const router = express.Router();
const bookingsRouter = require('./bookings');
const salaryRouter = require('./salary');
const nrpRouter = require('./nrp');
const tasksRouter = require('./tasks');
const compensationsRouter = require('./compensations');
const redListRouter = require('./redList');
const consumablesRouter = require('./consumables');
const settingsRouter = require('./settings');

router.use('/api/bookings', bookingsRouter);
router.use('/api/salary', salaryRouter);
router.use('/api/nrp', nrpRouter);
router.use('/api/tasks', tasksRouter);
router.use('/api/compensations', compensationsRouter);
router.use('/api/red-list', redListRouter);
router.use('/api/consumables', consumablesRouter);
router.use('/api/settings', settingsRouter);

module.exports = router;
