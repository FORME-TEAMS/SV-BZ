const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { readBookings } = require('../services/csvParser');
const { getAllowedZonesByRole, getShortZoneName, normalizeZone } = require('../config/zones');

function resolveBookingsCsvPath(app) {
    const fallback = app.locals.csvPath || path.join(__dirname, '../data/bookings.csv');
    const prefix = 'workshifts_';

    const candidateDirs = [
        app.locals.workshiftsDir,
        process.env.WORKSHIFTS_DIR,
        process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Downloads') : null,
        'C:\\Users\\Администратор\\Downloads',
        'C:\\Users\\Administrator\\Downloads'
    ].filter(Boolean);

    try {
        for (const dir of candidateDirs) {
            if (!fs.existsSync(dir)) continue;
            const candidates = fs.readdirSync(dir)
                .filter((name) => name.toLowerCase().startsWith(prefix) && (name.toLowerCase().endsWith('.csv') || name.toLowerCase().endsWith('.cvs')))
                .map((name) => {
                    const fullPath = path.join(dir, name);
                    const stat = fs.statSync(fullPath);
                    return { fullPath, mtimeMs: stat.mtimeMs };
                })
                .sort((a, b) => b.mtimeMs - a.mtimeMs);

            if (candidates.length > 0) {
                app.locals.lastResolvedCsvPath = candidates[0].fullPath;
                return candidates[0].fullPath;
            }
        }
    } catch (e) {
        console.error('Ошибка поиска workshifts файла:', e.message);
    }

    if (app.locals.lastResolvedCsvPath && fs.existsSync(app.locals.lastResolvedCsvPath)) {
        return app.locals.lastResolvedCsvPath;
    }

    return fallback;
}

router.get('/:date', async (req, res) => {
    try {
        const csvPath = resolveBookingsCsvPath(req.app);
        const bookings = await readBookings(csvPath);
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const allowedZones = getAllowedZonesByRole(roleType).map(normalizeZone);
        const dateBookings = bookings.filter(b => b.date === req.params.date && allowedZones.includes(b.zoneFull));
        const result = dateBookings.map(b => ({
            fullname: b.fullname,
            zone: b.zone,
            zoneFull: b.zoneFull,
            date: b.date,
            role: b.role,
            status: b.status
        }));
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/free-zones/:date', async (req, res) => {
    try {
        const csvPath = resolveBookingsCsvPath(req.app);
        const bookings = await readBookings(csvPath);

        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const allowedZones = getAllowedZonesByRole(roleType);

        const bookedZones = bookings
            .filter(b => b.date === req.params.date)
            .map(b => b.zoneFull);

        const freeZones = [];
        for (let i = 0; i < allowedZones.length; i++) {
            const normalizedZone = normalizeZone(allowedZones[i]);
            if (!bookedZones.includes(normalizedZone)) {
                freeZones.push(getShortZoneName(allowedZones[i]));
            }
        }

        res.json(freeZones);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});


router.get('/executors/all', async (req, res) => {
    try {
        const csvPath = resolveBookingsCsvPath(req.app);
        const bookings = await readBookings(csvPath);
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const allowedZones = getAllowedZonesByRole(roleType).map(normalizeZone);

        const executors = [...new Set(
            bookings
                .filter((b) => allowedZones.includes(b.zoneFull) && b.fullname)
                .map((b) => b.fullname.trim())
                .filter(Boolean)
        )].sort((a, b) => a.localeCompare(b, 'ru'));

        res.json(executors);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/zones/all', (req, res) => {
    const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
    const shortZones = getAllowedZonesByRole(roleType).map(zone => getShortZoneName(zone));
    res.json(shortZones);
});

module.exports = router;
