const express = require('express');
const router = express.Router();
const bookingsRouter = require('./bookings');
const salaryRouter = require('./salary');

router.use('/api/bookings', bookingsRouter);
router.use('/api/salary', salaryRouter);

module.exports = router;