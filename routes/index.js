const express = require('express');
const router = express.Router();
const bookingsRouter = require('./bookings');
const salaryRouter = require('./salary');
const nrpRouter = require('./nrp');
const tasksRouter = require('./tasks');

router.use('/api/bookings', bookingsRouter);
router.use('/api/salary', salaryRouter);
router.use('/api/nrp', nrpRouter);
router.use('/api/tasks', tasksRouter);

module.exports = router;
