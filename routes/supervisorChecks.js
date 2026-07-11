const express = require('express');
const router = express.Router();
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { ensureSupervisorCheckDay, updateSupervisorCheckRow, todayIso } = require('../services/supervisorCheckService');

function normalizeCityFilter(value) {
    return String(value || '').trim();
}

function cityScopeFromRequest(req) {
    const city = normalizeCityFilter(req.query.city);
    if (city) {
        if (!canAccessCity(req.authUser, city)) return null;
        return [city];
    }
    return cityScopeForQuery(req.authUser);
}

router.get('/day', async (req, res) => {
    try {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayIso();
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к выбранному городу' });
        const day = await ensureSupervisorCheckDay(req.app, { date, roleType: req.query.roleType === 'courier' ? 'courier' : 'engineer', cityScope, force: req.query.force === '1' });
        res.json({ success: true, day });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.patch('/day/:date/rows/:rowId', async (req, res) => {
    try {
        const date = req.params.date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Некорректная дата' });
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к выбранному городу' });
        const city = normalizeCityFilter(req.body?.city) || (Array.isArray(cityScope) && cityScope.length ? cityScope.join(', ') : 'Все доступные города');
        const row = updateSupervisorCheckRow(req.app, { date, city, rowId: req.params.rowId, patch: req.body || {} });
        res.json({ success: true, row });
    } catch (error) {
        const status = /не сформирована|не найдена/i.test(error.message) ? 404 : 500;
        res.status(status).json({ error: error.message });
    }
});

module.exports = router;
