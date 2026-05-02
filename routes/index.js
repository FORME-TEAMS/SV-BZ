const express = require('express');
const router = express.Router();
const bookingsRouter = require('./bookings');
const salaryRouter = require('./salary');
const nrpRouter = require('./nrp');

router.use('/api/bookings', bookingsRouter);
router.use('/api/salary', salaryRouter);
router.use('/api/nrp', nrpRouter);

module.exports = router;
