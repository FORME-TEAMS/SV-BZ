const express = require('express');
const multer = require('multer');
const { readNrpRecords, saveNrpRecords, parseFlexibleBuffer, normalizeRecord, toCsv, readBaseRecords, saveBaseRecords, replaceWithIncomingByDisplayNumber, sortNrpRecords, syncNrpFromMasterJson } = require('../services/nrpService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.get('/', (req, res) => {
    const records = sortNrpRecords(readNrpRecords());
    res.json(records);
});

router.post('/', (req, res) => {
    const records = readNrpRecords();
    const record = normalizeRecord(req.body || {});
    if (!record.placeName || !record.displayNumber) {
        return res.status(400).json({ error: 'PlaceName и DisplayNumber обязательны' });
    }
    records.unshift(record);
    saveNrpRecords(records);
    res.json({ success: true });
});

router.put('/:displayNumber', (req, res) => {
    const displayNumber = (req.params.displayNumber || '').trim();
    const records = readNrpRecords();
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
    saveNrpRecords(records);
    res.json({ success: true });
});

router.delete('/:displayNumber', (req, res) => {
    const displayNumber = (req.params.displayNumber || '').trim();
    const records = readNrpRecords();
    const next = records.filter(r => (r.displayNumber || '').trim() !== displayNumber);
    if (next.length === records.length) {
        return res.status(404).json({ error: 'Запись не найдена' });
    }
    saveNrpRecords(next);
    res.json({ success: true });
});

router.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'Файл не загружен' });
    }
    const parsed = parseFlexibleBuffer(req.file.buffer);
    const existing = readNrpRecords();

    // Первый загруженный файл сохраняем как основной (базовый) без красной подсветки
    if (existing.length === 0) {
        const baseRecords = parsed.map(item => ({ ...item, isNew: false }));
        saveBaseRecords(baseRecords);
        saveNrpRecords(baseRecords);
        return res.json({ success: true, uploaded: parsed.length, added: 0, total: baseRecords.length, baselineCreated: true });
    }

    const { records, addedCount } = replaceWithIncomingByDisplayNumber(existing, parsed);
    saveNrpRecords(records);
    if (readBaseRecords().length === 0) {
        saveBaseRecords(existing);
    }
    res.json({ success: true, uploaded: parsed.length, added: addedCount, total: records.length, removed: Math.max(existing.length - (records.length - addedCount), 0) });
});

router.get('/download', (req, res) => {
    const records = sortNrpRecords(readNrpRecords());
    const csv = toCsv(records);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nrp_export.csv"');
    res.send(csv);
});

module.exports = router;

router.post('/sync-master', (req, res) => {
    try {
        const result = syncNrpFromMasterJson();
        res.json({ success: true, ...result });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});
