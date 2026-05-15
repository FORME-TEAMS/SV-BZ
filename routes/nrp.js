const express = require('express');
const multer = require('multer');
const { getPool } = require('../services/db');
const { logAudit, listAuditLogs } = require('../services/auditService');
const { validateCreateOrUpdateNrp, mapValidationErrors } = require('../services/nrpValidation');
const { listUsers } = require('../services/authService');
const { 
    readNrpRecords, 
    saveNrpRecords, 
    getNrpStorageStatus,
    parseFlexibleBuffer, 
    validateNrpCsvHeaders,
    findRecordsMissingRequiredFields,
    normalizeRecord, 
    toCsv, 
    buildNrpTemplate,
    readBaseRecords, 
    saveBaseRecords, 
    appendNewByDisplayNumber,
    sortNrpRecords, 
    syncNrpFromMasterJson,
    analyzeImportBuffer 
} = require('../services/nrpService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

function currentLogin(req) {
    return req.authUser?.login || 'unknown';
}

function statusOf(record) {
    return record.processingStatus || (record.isObserved ? 'observed' : record.isImportant ? 'important' : record.isTrackerTask ? 'pending_tracker' : (record.tracker || '').trim() ? 'tracker' : 'new');
}

function hasTracker(record) {
    return statusOf(record) === 'tracker';
}

function isTrackerGroup(record) {
    return statusOf(record) === 'tracker';
}

function isUnprocessed(record) {
    return statusOf(record) === 'new';
}

function matchesNrpSearch(record, query) {
    if (!query) return true;
    const normalizedQuery = query.toLowerCase();
    const haystack = [
        record.displayNumber,
        record.placeName,
        record.address,
        record.reason,
        record.tracker,
        record.status,
        record.franchiseeName,
        record.b2b,
        record.createdBy
    ].map((value) => String(value || '').toLowerCase()).join(' ');
    return haystack.includes(normalizedQuery);
}


function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object || {}, key);
}

function bodyHasStatusOverride(body = {}) {
    return hasOwn(body, 'processingStatus') || hasOwn(body, 'processing_status') || hasOwn(body, 'isTrackerTask') || hasOwn(body, 'isObserved') || hasOwn(body, 'isImportant') || hasOwn(body, 'isNew');
}

function applyTrackerStatusFromEdit(current, body = {}) {
    if (!hasOwn(body, 'tracker') || bodyHasStatusOverride(body)) return body;

    const tracker = String(body.tracker || '').trim();
    if (tracker) return { ...body, processingStatus: 'tracker', isTrackerTask: true };
    if ((current.processingStatus || '') === 'tracker') return { ...body, processingStatus: 'new', isTrackerTask: false };
    return body;
}


async function sanitizeCreatedByForUpdate(req, body = {}, current) {
    if (!hasOwn(body, 'createdBy')) return body;
    if (req.authUser?.role !== 'admin') {
        const { createdBy, ...rest } = body;
        return rest;
    }
    const editorsAndAdmins = (await listUsers()).filter((user) => ['admin', 'manager'].includes(user.role) && user.isActive).map((user) => user.login);
    if (!editorsAndAdmins.includes(String(body.createdBy || '').trim())) {
        throw new Error('Нельзя назначить этого пользователя как автора');
    }
    return { ...body, createdBy: String(body.createdBy || '').trim() || current.createdBy };
}

function getFirstQueryValue(value) {
    return Array.isArray(value) ? value[0] : value;
}

function filterNrpRecords(records, { tab = 'tracker', query = '' } = {}) {
    const requestTab = String(getFirstQueryValue(tab) || 'tracker');
    const normalizedTab = ['tracker', 'pending_tracker', 'observed', 'important', 'archived', 'unprocessed'].includes(requestTab) ? requestTab : 'tracker';
    const normalizedQuery = String(getFirstQueryValue(query) || '').trim();
    const source = normalizedQuery ? records : records.filter((record) => {
        if (normalizedTab === 'pending_tracker') return statusOf(record) === 'pending_tracker';
        if (normalizedTab === 'observed') return statusOf(record) === 'observed';
        if (normalizedTab === 'important') return statusOf(record) === 'important';
        if (normalizedTab === 'archived') return statusOf(record) === 'archived';
        if (normalizedTab === 'unprocessed') return isUnprocessed(record);
        return isTrackerGroup(record);
    });
    return source.filter((record) => matchesNrpSearch(record, normalizedQuery));
}

router.get('/', async (req, res) => {
    try {
        const storage = await getNrpStorageStatus();
        const records = sortNrpRecords(await readNrpRecords());
        const page = Math.max(1, Number(req.query.page || 1));
        const size = Math.max(1, Math.min(500, Number(req.query.size || records.length || 1)));
        const offset = (page - 1) * size;
        const paged = records.slice(offset, offset + size);
        const usePagination = req.query.page || req.query.size;
        res.setHeader('X-NRP-Data-Source', storage.source);
        console.log(`📤 GET /api/nrp: returning ${usePagination ? paged.length : records.length} records from ${storage.source}`);
        if (usePagination) return res.json({ items: paged, page, size, total: records.length, pages: Math.ceil(records.length / size) });
        res.json(records);
    } catch (error) {
        console.error('❌ Error in GET /:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});



router.get('/source', async (req, res) => {
    try {
        res.json(await getNrpStorageStatus());
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/:displayNumber/history', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const logs = (await listAuditLogs(500)).filter((log) => log.entityType === 'nrp' && String(log.entityId) === displayNumber);
        res.json({ logs });
    } catch (error) {
        console.error('❌ Error in GET /history:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.post('/', async (req, res) => {
    try {
        const records = await readNrpRecords({ includeDeleted: true });
        const validation = validateCreateOrUpdateNrp(req.body || {}, { isUpdate: false });
        if (!validation.valid) {
            return res.status(400).json({ error: 'Некорректные данные', errors: mapValidationErrors(validation.errors) });
        }
        const record = normalizeRecord({ ...(req.body || {}), createdBy: currentLogin(req) });
        if (records.some((item) => (item.displayNumber || '').trim() === record.displayNumber && !item.deletedAt)) {
            return res.status(409).json({ error: `Аппарат ${record.displayNumber} уже есть в базе` });
        }
        records.unshift(record);
        await saveNrpRecords(records);
        await logAudit({ entityType: 'nrp', entityId: record.displayNumber, action: 'create', createdBy: currentLogin(req), after: record });
        res.json({ success: true });
    } catch (error) {
        console.error('❌ Error in POST /:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.put('/:displayNumber', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const records = await readNrpRecords({ includeDeleted: true });
        const idx = records.findIndex(r => (r.displayNumber || '').trim() === displayNumber && !r.deletedAt);
        if (idx === -1) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }

        const current = records[idx];
        const validation = validateCreateOrUpdateNrp({ ...current, ...(req.body || {}) }, { isUpdate: true });
        if (!validation.valid) {
            return res.status(400).json({ error: 'Некорректные данные', errors: mapValidationErrors(validation.errors) });
        }
        const sanitizedBody = await sanitizeCreatedByForUpdate(req, req.body || {}, current);
        const body = applyTrackerStatusFromEdit(current, sanitizedBody);
        const updated = normalizeRecord({
            ...current,
            ...body,
            displayNumber: current.displayNumber
        });
        records[idx] = updated;
        await saveNrpRecords(records);
        const statusAction = current.processingStatus !== updated.processingStatus ? `status_${updated.processingStatus}` : 'update';
        await logAudit({ entityType: 'nrp', entityId: updated.displayNumber, action: statusAction, createdBy: currentLogin(req), before: current, after: updated });
        res.json({ success: true });
    } catch (error) {
        console.error('❌ Error in PUT /:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.delete('/:displayNumber', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const records = await readNrpRecords({ includeDeleted: true });
        const idx = records.findIndex(r => (r.displayNumber || '').trim() === displayNumber && !r.deletedAt);
        if (idx === -1) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }
        const before = records[idx];
        records[idx] = normalizeRecord({ ...before, deletedAt: new Date().toISOString(), deletedBy: currentLogin(req) });
        await saveNrpRecords(records);
        await logAudit({ entityType: 'nrp', entityId: displayNumber, action: 'soft_delete', createdBy: currentLogin(req), before, after: records[idx] });
        res.json({ success: true });
    } catch (error) {
        console.error('❌ Error in DELETE /:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.post('/:displayNumber/restore', async (req, res) => {
    try {
        const displayNumber = (req.params.displayNumber || '').trim();
        const records = await readNrpRecords({ includeDeleted: true });
        const idx = records.findIndex(r => (r.displayNumber || '').trim() === displayNumber && r.deletedAt);
        if (idx === -1) return res.status(404).json({ error: 'Удаленная запись не найдена' });
        const before = records[idx];
        records[idx] = normalizeRecord({ ...before, deletedAt: '', deletedBy: '' });
        await saveNrpRecords(records);
        await logAudit({ entityType: 'nrp', entityId: displayNumber, action: 'restore', createdBy: currentLogin(req), before, after: records[idx] });
        res.json({ success: true });
    } catch (error) {
        console.error('❌ Error in POST /restore:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.post('/upload/preview', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Файл не загружен', errors: [{ row: 0, column: 'file', value: '', reason: 'Файл не загружен' }] });
        const importMeta = analyzeImportBuffer(req.file.buffer);
        const headerCheck = validateNrpCsvHeaders(req.file.buffer);
        const parsed = headerCheck.valid ? parseFlexibleBuffer(req.file.buffer) : [];
        const rowsWithMissingFields = headerCheck.valid ? findRecordsMissingRequiredFields(parsed) : [];
        const existing = await readNrpRecords({ includeDeleted: true });
        const existingNumbers = new Set(existing.map((record) => record.displayNumber));
        const fileNumbers = new Set();
        let duplicates = 0;
        let added = 0;
        for (const record of parsed) {
            if (existingNumbers.has(record.displayNumber) || fileNumbers.has(record.displayNumber)) duplicates += 1;
            else added += 1;
            fileNumbers.add(record.displayNumber);
        }
        res.json({
            success: headerCheck.valid && rowsWithMissingFields.length === 0,
            columns: headerCheck.fields || [],
            missingHeaders: headerCheck.missing || [],
            missingRows: rowsWithMissingFields.slice(0, 20),
            errors: [...(headerCheck.missing || []).map((item) => ({ row: 1, column: item.title, value: '', reason: 'Обязательная колонка отсутствует' })), ...rowsWithMissingFields.flatMap((item) => item.errors || [])].slice(0, 50),
            uploaded: parsed.length,
            detectedDelimiter: importMeta.delimiter,
            headerMode: importMeta.headerMode,
            added,
            skippedDuplicates: duplicates
        });
    } catch (error) {
        console.error('❌ Error in POST /upload/preview:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.post('/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Файл не загружен', errors: [{ row: 0, column: 'file', value: '', reason: 'Файл не загружен' }] });
        }
        
        const importMeta = analyzeImportBuffer(req.file.buffer);
        const headerCheck = validateNrpCsvHeaders(req.file.buffer);
        if (!headerCheck.valid) {
            return res.status(400).json({
                error: `Файл должен содержать обязательные поля: display_number, place_name, address. Не хватает: ${headerCheck.missing.map((item) => item.title).join(', ')}`,
                errors: headerCheck.missing.map((item) => ({ row: 1, column: item.title, value: '', reason: 'Обязательная колонка отсутствует' }))
            });
        }

        const login = currentLogin(req);
        const parsed = parseFlexibleBuffer(req.file.buffer);
        if (!parsed.length) {
            return res.status(400).json({ error: 'В файле нет записей для загрузки', errors: [{ row: 0, column: 'file', value: '', reason: 'В файле нет записей для загрузки' }] });
        }
        const rowsWithMissingFields = findRecordsMissingRequiredFields(parsed);
        if (rowsWithMissingFields.length) {
            return res.status(400).json({
                error: `В файле есть строки без обязательных полей: ${rowsWithMissingFields.slice(0, 5).map((item) => `строка ${item.row}: ${item.missingFields.join(', ')}`).join('; ')}`,
                errors: rowsWithMissingFields.flatMap((item) => item.errors || []).slice(0, 50)
            });
        }
        console.log(`📁 Parsed ${parsed.length} records from file`);
        
        const existing = await readNrpRecords({ includeDeleted: true });
        const { records, addedCount, duplicateCount } = appendNewByDisplayNumber(existing, parsed, login);
        await saveNrpRecords(records);
        await logAudit({ entityType: 'nrp', entityId: 'bulk_upload', action: 'upload', createdBy: login, after: { uploaded: parsed.length, added: addedCount, skippedDuplicates: duplicateCount } });
        
        if (readBaseRecords().length === 0) {
            saveBaseRecords(existing.filter((record) => !record.deletedAt));
        }
        
        res.json({ success: true, uploaded: parsed.length, added: addedCount, skippedDuplicates: duplicateCount, total: records.length });
    } catch (error) {
        console.error('❌ Error in POST /upload:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.get('/template.csv', (req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nrp_template.csv"');
    res.send(buildNrpTemplate());
});

router.get('/download', async (req, res) => {

    try {
        const records = sortNrpRecords(await readNrpRecords());
        const requestTab = String(req.query.tab || '').trim();
        const shouldExportAll = !requestTab || requestTab === 'all';
        const filtered = shouldExportAll
            ? records.filter((record) => matchesNrpSearch(record, String(req.query.q || req.query.search || '').trim()))
            : filterNrpRecords(records, {
                tab: requestTab,
                query: req.query.q || req.query.search
            });
        const csv = toCsv(filtered);
        const suffix = new Date().toISOString().slice(0, 10);
        const tabName = shouldExportAll
            ? 'all'
            : ({ tracker: 'tracker', pending_tracker: 'pending_tracker', observed: 'observed', important: 'important', archived: 'archived', unprocessed: 'new' }[requestTab] || 'tracker');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="nrp_${tabName}_${suffix}.csv"`);
        res.send(csv);
    } catch (error) {
        console.error('❌ Error in GET /download:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.post('/sync-master', async (req, res) => {
    try {
        const result = await syncNrpFromMasterJson();
        res.json({ success: true, ...result });
    } catch (error) {
        console.error('❌ Error in POST /sync-master:', error.message);
        res.status(500).json({ error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    }
});

router.get('/check-db', async (req, res) => {
    try {
        const pool = await getPool();
        if (!pool) {
            const storage = await getNrpStorageStatus();
            return res.json({ connected: false, error: 'DB not connected', storage });
        }
        const [rows] = await pool.query('SELECT COUNT(*) as count FROM nrp_records');
        const [sample] = await pool.query('SELECT * FROM nrp_records LIMIT 5');
        res.json({ 
            connected: true, 
            count: rows[0].count,
            sample: sample,
            storage: await getNrpStorageStatus()
        });
    } catch (error) {
        console.error('❌ Error in GET /check-db:', error.message);
        res.json({ connected: false, error: error.message });
    }
});

module.exports = router;