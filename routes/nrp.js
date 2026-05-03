const express = require('express');
const multer = require('multer');
const { readNrpRecords, saveNrpRecords, parseFlexibleBuffer, normalizeRecord, toCsv, readBaseRecords, saveBaseRecords, replaceWithIncomingByDisplayNumber, sortNrpRecords, syncNrpFromMasterJson } = require('../services/nrpService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.get('/', async (req, res) => {
    const records = sortNrpRecords(await readNrpRecords());
    res.json(records);
});

router.post('/', async (req, res) => {
    const records = await readNrpRecords();
    const record = normalizeRecord(req.body || {});
    if (!record.placeName || !record.displayNumber) {
        return res.status(400).json({ error: 'PlaceName и DisplayNumber обязательны' });
    }
    records.unshift(record);
    await saveNrpRecords(records);
    res.json({ success: true });
});

router.put('/:displayNumber', async (req, res) => {
    const displayNumber = (req.params.displayNumber || '').trim();
    const records = await readNrpRecords();
    const idx = records.findIndex(r => (r.displayNumber || '').trim() === displayNumber);
    if (idx === -1) {
        return res.status(404).json({ error: 'Запись не найдена' });
    }

    const current = records[idx];
    const updated = normalizeRecord({
        ...current,
        ...req.body,
        displayNumber: current.displayNumber
    });
    records[idx] = updated;
    await saveNrpRecords(records);
    res.json({ success: true });
});

router.delete('/:displayNumber', async (req, res) => {
    const displayNumber = (req.params.displayNumber || '').trim();
    const records = await readNrpRecords();
    const next = records.filter(r => (r.displayNumber || '').trim() !== displayNumber);
    if (next.length === records.length) {
        return res.status(404).json({ error: 'Запись не найдена' });
    }
    await saveNrpRecords(next);
    res.json({ success: true });
});

router.post('/upload', upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Файл не загружен' });
    }
    const parsed = parseFlexibleBuffer(req.file.buffer);
    const existing = await readNrpRecords();

    // Первый загруженный файл сохраняем как основной (базовый) без красной подсветки
    if (existing.length === 0) {
        const baseRecords = parsed.map(item => ({ ...item, isNew: false }));
        saveBaseRecords(baseRecords);
        await saveNrpRecords(baseRecords);
        return res.json({ success: true, uploaded: parsed.length, added: 0, total: baseRecords.length, baselineCreated: true });
    }

    const { records, addedCount } = replaceWithIncomingByDisplayNumber(existing, parsed);
    await saveNrpRecords(records);
    if (readBaseRecords().length === 0) {
        saveBaseRecords(existing);
    }
    res.json({ success: true, uploaded: parsed.length, added: addedCount, total: records.length, removed: Math.max(existing.length - (records.length - addedCount), 0) });
});

router.get('/download', async (req, res) => {
    const records = sortNrpRecords(await readNrpRecords());
    const csv = toCsv(records);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nrp_export.csv"');
    res.send(csv);
});

router.post('/sync-master', async (req, res) => {
    try {
        const result = await syncNrpFromMasterJson();
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

module.exports = router;
