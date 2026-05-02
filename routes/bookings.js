const express = require('express');
const router = express.Router();
const { readBookings } = require('../services/csvParser');
const { ALLOWED_ZONES, getShortZoneName, normalizeZone } = require('../config/zones');

// Получить бронирования на конкретную дату
router.get('/:date', async (req, res) => {
    try {
        const csvPath = req.app.locals.csvPath || require('path').join(__dirname, '../data/bookings.csv');
        const bookings = await readBookings(csvPath);
        const dateBookings = bookings.filter(b => b.date === req.params.date);
        const result = dateBookings.map(b => ({
            fullname: b.fullname,
            zone: b.zone,
            zoneFull: b.zoneFull,
            date: b.date,
            role: b.role
        }));
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Получить свободные зоны на дату
router.get('/free-zones/:date', async (req, res) => {
    try {
        const csvPath = req.app.locals.csvPath || require('path').join(__dirname, '../data/bookings.csv');
        const bookings = await readBookings(csvPath);
        
        const bookedZones = bookings
            .filter(b => b.date === req.params.date)
            .map(b => b.zoneFull);
        
        const freeZones = [];
        for (let i = 0; i < ALLOWED_ZONES.length; i++) {
            const normalizedZone = normalizeZone(ALLOWED_ZONES[i]);
            if (!bookedZones.includes(normalizedZone)) {
                freeZones.push(getShortZoneName(ALLOWED_ZONES[i]));
            }
        }
        
        res.json(freeZones);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Получить все зоны
router.get('/zones/all', (req, res) => {
    const shortZones = ALLOWED_ZONES.map(zone => getShortZoneName(zone));
    res.json(shortZones);
});

module.exports = router;