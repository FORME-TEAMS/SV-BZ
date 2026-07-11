const express = require('express');
const router = express.Router();
const { ensureSupervisorCheckDay, updateSupervisorCheckRow, todayIso } = require('../services/supervisorCheckService');

router.get('/day', async (req, res) => {
    try {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayIso();
        const day = await ensureSupervisorCheckDay(req.app, { date, roleType: req.query.roleType === 'courier' ? 'courier' : 'engineer', force: req.query.force === '1' });
        res.json({ success: true, day });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.patch('/day/:date/rows/:rowId', async (req, res) => {
    try {
        const date = req.params.date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Некорректная дата' });
        const row = updateSupervisorCheckRow(req.app, { date, rowId: req.params.rowId, patch: req.body || {} });
        res.json({ success: true, row });
    } catch (error) {
        const status = /не сформирована|не найдена/i.test(error.message) ? 404 : 500;
        res.status(status).json({ error: error.message });
    }
});

module.exports = router;
