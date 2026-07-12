const express = require('express');
const router = express.Router();
const {
    readStore,
    upsertWorker,
    deleteWorker,
    upsertPolygon,
    deletePolygon,
    copyCourierPolygonsToStore,
    generateSchedule,
    listGeneratorPolygons,
    buildExportXlsxBuffer,
    CENTRAL_POLYGONS
} = require('../services/scheduleGenerationService');

router.get('/config', async (req, res) => {
    try {
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const store = readStore(req.app?.locals?.scheduleGeneratorPath);
        const polygons = await listGeneratorPolygons(roleType, req.app);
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

router.post('/polygons', (req, res) => {
    try {
        const polygon = upsertPolygon(req.app, req.body || {});
        res.json({ success: true, polygon, polygons: readStore(req.app?.locals?.scheduleGeneratorPath).polygons });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

router.post('/polygons/copy-courier', async (req, res) => {
    try {
        const polygons = await copyCourierPolygonsToStore(req.app, 'courier');
        res.json({ success: true, polygons });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.delete('/polygons/:id', (req, res) => {
    try {
        deletePolygon(req.app, req.params.id);
        res.json({ success: true, polygons: readStore(req.app?.locals?.scheduleGeneratorPath).polygons });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

async function buildSchedule(req) {
    const roleType = req.body?.roleType === 'engineer' ? 'engineer' : 'courier';
    const store = readStore(req.app?.locals?.scheduleGeneratorPath);
    const polygons = await listGeneratorPolygons(roleType, req.app);
    return generateSchedule({ workers: store.workers, polygons, start: req.body?.start, days: req.body?.days || 7 });
}

router.post('/generate', async (req, res) => {
    try {
        const schedule = await buildSchedule(req);
        res.json({ success: true, schedule });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/export.xlsx', async (req, res) => {
    try {
        const schedule = await buildSchedule(req);
        const xlsx = buildExportXlsxBuffer(schedule);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="schedule-generator-${Date.now()}.xlsx"`);
        res.send(xlsx);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
