const express = require('express');
const router = express.Router();
const { readStore, upsertWorker, deleteWorker, generateSchedule, listGeneratorPolygons, CENTRAL_POLYGONS } = require('../services/scheduleGenerationService');

router.get('/config', async (req, res) => {
    try {
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const store = readStore(req.app?.locals?.scheduleGeneratorPath);
        const polygons = await listGeneratorPolygons(roleType);
        res.json({ workers: store.workers, polygons, centralPolygons: CENTRAL_POLYGONS });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/workers', (req, res) => {
    try {
        const worker = upsertWorker(req.app, req.body || {});
        res.json({ success: true, worker, workers: readStore(req.app?.locals?.scheduleGeneratorPath).workers });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.delete('/workers/:id', (req, res) => {
    try {
        deleteWorker(req.app, req.params.id);
        res.json({ success: true, workers: readStore(req.app?.locals?.scheduleGeneratorPath).workers });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/generate', async (req, res) => {
    try {
        const roleType = req.body?.roleType === 'engineer' ? 'engineer' : 'courier';
        const store = readStore(req.app?.locals?.scheduleGeneratorPath);
        const polygons = await listGeneratorPolygons(roleType);
        const schedule = generateSchedule({ workers: store.workers, polygons, start: req.body?.start, days: req.body?.days || 7 });
        res.json({ success: true, schedule });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
