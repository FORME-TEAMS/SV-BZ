const { getVendingsIndex } = require('./vendingsIndexService');
const { franchiseeName } = require('./franchiseDirectory');
const fs = require('fs');
const path = require('path');
const { TextDecoder } = require('util');
const { getPool, isDevFallbackEnabled } = require('./db');
const csvService = require('./csvService');
const { normalizeCityName } = require('./cityDirectory');

const DATA_FILE = path.join(__dirname, '../data/nrp.json');
const BASE_FILE = path.join(__dirname, '../data/nrp_base.json');
const NRP_PROCESSING_STATUSES = ['new', 'pending_tracker', 'tracker', 'observed', 'important', 'repair', 'done', 'warehouse', 'archived'];

const MASTER_FILE = process.env.MASTER_APPARATUS_FILE || process.env.MASTER_APPARATUS_JSON || path.join(__dirname, '../data/apparatus_master.cvs');

const REQUIRED_NRP_IMPORT_FIELDS = [
    ['displayNumber', 'display_number'],
    ['placeName', 'place_name'],
    ['address', 'address']
];

const CSV_HEADERS = [
    ['displayNumber', 'Номер аппарата'],
    ['placeName', 'Название'],
    ['address', 'Адрес'],
    ['city', 'Франшиза'],
    ['reason', 'Причина'],
    ['tracker', 'Трекер'],
    ['status', 'Статус'],
    ['isNew', 'Новый'],
    ['isImportant', 'Важный'],
    ['isTrackerTask', 'Трекер-задача'],
    ['isObserved', 'Наблюдение'],
    ['createdBy', 'Создал'],
    ['vendingType', 'Тип аппарата'],
    ['cellsTotal', 'Всего ячеек'],
    ['lastDisconnection', 'Последнее отключение'],
    ['daysOffline', 'Дней офлайн'],
    ['franchiseeName', 'Франчайзи'],
    ['b2b', 'B2B'],
    ['reportDate', 'Дата отчета']
];

function readJsonFile(filePath) {
    try {
        if (!fs.existsSync(filePath)) return [];
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return Array.isArray(parsed) ? parsed.map(normalizeRecord) : [];
    } catch (error) {
        console.error(`❌ Error reading ${filePath}:`, error.message);
        return [];
    }
}

function saveJsonFile(filePath, records) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(records.map(normalizeRecord), null, 2), 'utf8');
}


async function getNrpStorageStatus() {
    const jsonRecords = readJsonFile(DATA_FILE);
    const status = {
        source: 'json',
        dbConnected: false,
        dbCount: null,
        jsonCount: jsonRecords.filter((record) => !record.deletedAt).length,
        jsonFile: DATA_FILE,
        fallbackEnabled: isDevFallbackEnabled(),
        error: ''
    };

    try {
        const pool = await getPool();
        if (!pool) {
            status.error = 'DB not connected; using JSON fallback when allowed';
            return status;
        }
        const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM nrp_records WHERE deleted_at IS NULL');
        status.source = 'mysql';
        status.dbConnected = true;
        status.dbCount = Number(count || 0);
        status.error = '';
        return status;
    } catch (error) {
        status.error = error.message;
        return status;
    }
}

async function readNrpRecords({ includeDeleted = false } = {}) {
    try {
        const pool = await getPool();
        if (!pool) {
            if (!isDevFallbackEnabled()) throw new Error('DB not connected; JSON fallback disabled outside dev mode');
            const records = readJsonFile(DATA_FILE);
            return includeDeleted ? records : records.filter((record) => !record.deletedAt);
        }

        const [rows] = await pool.query(includeDeleted ? 'SELECT * FROM nrp_records ORDER BY created_at DESC' : 'SELECT * FROM nrp_records WHERE deleted_at IS NULL ORDER BY created_at DESC');

        return rows.map((row) => normalizeRecord({
            placeName: row.place_name,
            address: row.address,
            displayNumber: row.display_number,
            vendingType: row.vending_type,
            cellsTotal: row.cells_total,
            lastDisconnection: row.last_disconnection,
            daysOffline: row.days_offline,
            franchiseeName: row.franchisee_name,
            b2b: row.b2b,
            reason: row.reason,
            tracker: row.tracker,
            status: row.status,
            processingStatus: row.processing_status,
            reportDate: row.report_date,
            isNew: row.is_new,
            isImportant: row.is_important,
            isTrackerTask: row.is_tracker_task,
            isObserved: row.is_observed,
            createdBy: row.created_by,
            deletedAt: row.deleted_at,
            deletedBy: row.deleted_by
        })).filter((record) => includeDeleted || !record.deletedAt);
    } catch (error) {
        console.error('❌ Error reading records:', error.message);
        if (!isDevFallbackEnabled()) throw error;
        return readJsonFile(DATA_FILE);
    }
}

async function saveNrpRecords(records) {
    const normalized = Array.from(
        new Map(records.map(normalizeRecord).filter((r) => r.displayNumber).map((record) => [record.displayNumber, record])).values()
    );

    try {
        const pool = await getPool();
        if (!pool) {
            if (!isDevFallbackEnabled()) throw new Error('DB not connected; JSON fallback disabled outside dev mode');
            saveJsonFile(DATA_FILE, normalized);
            return true;
        }

        await pool.query('DELETE FROM nrp_records');
        if (!normalized.length) return true;

        const values = normalized.map((r) => [
            r.displayNumber,
            r.placeName || '',
            r.address || '',
            r.city || '76663cd1-710b-490f-aabc-997660fee3f7',
            r.vendingType || '',
            r.cellsTotal || '',
            r.lastDisconnection || '',
            r.daysOffline || '',
            r.franchiseeName || '',
            r.b2b || '',
            r.reason || '',
            r.tracker || '',
            r.status || '',
            r.processingStatus || 'new',
            r.reportDate || '',
            Number(Boolean(r.isNew)),
            Number(Boolean(r.isImportant)),
            Number(Boolean(r.isTrackerTask)),
            Number(Boolean(r.isObserved)),
            r.createdBy || '',
            r.deletedAt || null,
            r.deletedBy || null
        ]);

        await pool.query(
            `INSERT INTO nrp_records (
                display_number, place_name, address, city, vending_type, cells_total,
                last_disconnection, days_offline, franchisee_name, b2b, reason,
                tracker, status, processing_status, report_date, is_new, is_important, is_tracker_task, is_observed, created_by, deleted_at, deleted_by
            ) VALUES ?`,
            [values]
        );

        console.log(`✅ Saved ${normalized.length} records`);
        return true;
    } catch (error) {
        console.error('❌ Error saving records:', error.message);
        if (!isDevFallbackEnabled()) throw error;
        saveJsonFile(DATA_FILE, normalized);
        return true;
    }
}

async function clearAllRecords() {
    try {
        const pool = await getPool();
        if (pool) await pool.query('DELETE FROM nrp_records');
        else if (!isDevFallbackEnabled()) throw new Error('DB not connected; JSON fallback disabled outside dev mode');
        saveJsonFile(DATA_FILE, []);
        console.log('🗑️ All records cleared');
        return true;
    } catch (error) {
        console.error('❌ Error clearing:', error.message);
        return false;
    }
}

function normalizeProcessingStatus(record = {}) {
    const explicit = String(record.processingStatus || record.processing_status || '').trim().toLowerCase();
    if (NRP_PROCESSING_STATUSES.includes(explicit)) return explicit;
    if (record.isObserved) return 'observed';
    if (record.isImportant) return 'important';
    if (record.isTrackerTask) return 'pending_tracker';
    if ((record.tracker || '').trim()) return 'tracker';
    return 'new';
}

function statusFlags(processingStatus) {
    return {
        isNew: processingStatus === 'new',
        isImportant: processingStatus === 'important',
        isTrackerTask: processingStatus === 'pending_tracker',
        isObserved: processingStatus === 'observed'
    };
}

function normalizeRecord(record) {
    const processingStatus = normalizeProcessingStatus(record);
    const flags = statusFlags(processingStatus);
    return {
        placeName: (record.placeName || '').trim(),
        address: (record.address || '').trim(),
        franchiseeId: normalizeCityName(record.franchiseeId || record.franchisee_id || record.city || record.region || '76663cd1-710b-490f-aabc-997660fee3f7'),
        city: normalizeCityName(record.franchiseeId || record.franchisee_id || record.city || record.region || '76663cd1-710b-490f-aabc-997660fee3f7'),
        displayNumber: (record.displayNumber || '').toString().trim(),
        vendingType: (record.vendingType || '').trim(),
        cellsTotal: (record.cellsTotal || '').toString().trim(),
        lastDisconnection: (record.lastDisconnection || '').trim(),
        daysOffline: (record.daysOffline || '').toString().trim(),
        franchiseeName: franchiseeName(record.franchiseeId || record.franchisee_id || record.city || record.region || '76663cd1-710b-490f-aabc-997660fee3f7'),
        b2b: (record.b2b || '').trim(),
        reason: (record.reason || '').trim(),
        tracker: (record.tracker || '').trim(),
        status: (record.status || '').trim().toLowerCase(),
        processingStatus,
        reportDate: (record.reportDate || '').trim(),
        isNew: flags.isNew,
        isImportant: flags.isImportant,
        isTrackerTask: flags.isTrackerTask,
        isObserved: flags.isObserved,
        createdBy: (record.createdBy || '').trim(),
        deletedAt: (record.deletedAt || '').trim(),
        deletedBy: (record.deletedBy || '').trim()
    };
}

function sortNrpRecords(records) {
    return [...records].sort((a, b) => {
        const aRed = Boolean(a.isNew || a.isImportant);
        const bRed = Boolean(b.isNew || b.isImportant);
        if (aRed !== bRed) return aRed ? 1 : -1;

        const aTracker = (a.tracker || '').trim();
        const bTracker = (b.tracker || '').trim();
        const aReason = (a.reason || '').trim();
        const bReason = (b.reason || '').trim();

        const aPriority = aTracker ? 0 : (aReason ? 1 : 2);
        const bPriority = bTracker ? 0 : (bReason ? 1 : 2);
        if (aPriority !== bPriority) return aPriority - bPriority;

        return (a.displayNumber || '').localeCompare((b.displayNumber || ''), 'ru');
    });
}

function decodeBuffer(buffer) {
    return csvService.decodeCsvBuffer(buffer);
}

function parseDelimitedLine(line, delimiter) {
    return csvService.parseDelimitedLine(line, delimiter);
}

function splitRows(text) {
    return csvService.splitRows(text);
}

function detectDelimiter(headerLine) {
    return csvService.detectDelimiter(headerLine);
}

function normalizeHeader(header) {
    return String(header || '')
        .replace(/^\uFEFF/, '')
        .trim()
        .toLowerCase()
        .replace(/[ё]/g, 'е')
        .replace(/[\s_\-.()]+/g, '');
}

const HEADER_ALIASES = {
    placeName: ['placename', 'place', 'name', 'название', 'место', 'заведение', 'точка'],
    address: ['address', 'адрес'],
    city: ['franchiseeid', 'франшиза', 'city', 'город', 'регион', 'region'],
    displayNumber: ['displaynumber', 'номер', 'номераппарата', 'аппарат', 'станция'],
    vendingType: ['vendingtype', 'типаппарата', 'тип'],
    cellsTotal: ['cellstotal', 'всегоячеек', 'ячейки'],
    lastDisconnection: ['lastdisconnection', 'последнееотключение', 'отключение'],
    daysOffline: ['daysoffline', 'днейофлайн', 'дниофлайн'],
    franchiseeName: ['franchiseename', 'франчайзи'],
    b2b: ['b2b'],
    reason: ['reason', 'причина'],
    tracker: ['tracker', 'трекер', 'ссылканатрекер'],
    status: ['status', 'статус'],
    reportDate: ['reportdate', 'датаотчета', 'дата'],
    createdBy: ['createdby', 'создал', 'автор'],
    isNew: ['isnew', 'новый'],
    isImportant: ['isimportant', 'важный'],
    isTrackerTask: ['istrackertask', 'трекерзадача'],
    isObserved: ['isobserved', 'наблюдение']
};

function fieldForHeader(header) {
    const normalized = normalizeHeader(header);
    return Object.entries(HEADER_ALIASES).find(([, aliases]) => aliases.includes(normalized))?.[0] || null;
}



function looksLikeDisplayNumber(value) {
    return /^\d{3,}$/.test(String(value || '').trim());
}

function mapColumnsByPosition(headers, mappedFields) {
    const fallback = [...mappedFields];
    const need = ['displayNumber', 'placeName', 'address'];
    need.forEach((field, index) => {
        if (!fallback[index]) fallback[index] = field;
    });
    if (!fallback.some(Boolean)) return headers.map((_, index) => need[index] || null);
    return fallback;
}

function parseBoolean(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return ['1', 'true', 'yes', 'да', 'истина', 'важный', 'новый'].includes(normalized);
}

function getCsvFields(buffer) {
    const text = decodeBuffer(buffer);
    const rows = splitRows(text);
    if (!rows.length) return [];

    const delimiter = detectDelimiter(rows[0]);
    const headers = parseDelimitedLine(rows[0], delimiter);
    const mappedFields = headers.map(fieldForHeader);
    return mapColumnsByPosition(headers, mappedFields);
}

function validateNrpCsvHeaders(buffer) {
    const parsedFields = getCsvFields(buffer).filter(Boolean);
    const fields = new Set(parsedFields);
    const missing = REQUIRED_NRP_IMPORT_FIELDS
        .map(([field, title]) => ({ field, title }))
        .filter(({ field }) => !fields.has(field));
    return { valid: missing.length === 0, missing, fields: parsedFields };
}

function findRecordsMissingRequiredFields(records) {
    return records.map(normalizeRecord).reduce((missingRows, record, index) => {
        const row = index + 2;
        const errors = REQUIRED_NRP_IMPORT_FIELDS
            .filter(([field]) => !record[field])
            .map(([field, title]) => csvService.createImportError(row, title, record[field], 'Обязательное поле пустое'));
        if (errors.length) {
            missingRows.push({ row, missingFields: errors.map((error) => error.column), errors });
        }
        return missingRows;
    }, []);
}


function analyzeImportBuffer(buffer) {
    const text = decodeBuffer(buffer);
    const rows = splitRows(text);
    if (!rows.length) return { delimiter: ',', headerMode: 'empty', headers: [] };
    const delimiter = detectDelimiter(rows[0]);
    const headerCells = parseDelimitedLine(rows[0], delimiter);
    const mappedHeaderFields = headerCells.map(fieldForHeader);
    const hasKnownHeaders = mappedHeaderFields.some(Boolean);
    const firstCellLooksLikeData = looksLikeDisplayNumber(headerCells[0]);
    return {
        delimiter,
        headerMode: (!hasKnownHeaders && firstCellLooksLikeData) ? 'headerless' : 'header',
        headers: headerCells
    };
}

function parseFlexibleBuffer(buffer) {
    const text = decodeBuffer(buffer);
    const rows = splitRows(text);
    if (!rows.length) return [];

    const delimiter = detectDelimiter(rows[0]);
    const headerCells = parseDelimitedLine(rows[0], delimiter);
    const mappedHeaderFields = headerCells.map(fieldForHeader);
    const hasKnownHeaders = mappedHeaderFields.some(Boolean);
    const firstCellLooksLikeData = looksLikeDisplayNumber(headerCells[0]);
    const fields = mapColumnsByPosition(headerCells, mappedHeaderFields);
    const dataRows = (!hasKnownHeaders && firstCellLooksLikeData) ? rows : rows.slice(1);

    return dataRows.map((line) => {
        const cells = parseDelimitedLine(line, delimiter);
        const record = {};

        cells.forEach((value, index) => {
            const field = fields[index];
            if (!field) return;
            if (field === 'isNew') record.isNew = parseBoolean(value);
            else if (field === 'isImportant') record.isImportant = parseBoolean(value);
            else if (field === 'isTrackerTask') record.isTrackerTask = parseBoolean(value);
            else if (field === 'isObserved') record.isObserved = parseBoolean(value);
            else record[field] = value;
        });

        if (!record.displayNumber && cells[0] && /^\d+$/.test(cells[0].trim())) {
            record.displayNumber = cells[0];
        }

        return normalizeRecord(record);
    }).filter((record) => record.displayNumber);
}

function csvEscape(value) {
    return csvService.csvEscape(value, ';');
}

function toCsv(records, cityMeta = null) {
    const appliedHeaders = cityMeta ? [['appliedCityScope', 'applied_city_scope'], ['appliedCityFilter', 'applied_city_filter']] : [];
    const headers = [...appliedHeaders, ...CSV_HEADERS];
    const lines = [headers.map(([, title]) => csvEscape(title)).join(';')];
    records.map(normalizeRecord).forEach((record) => {
        const appliedValues = cityMeta ? { appliedCityScope: cityMeta.cityScopeLabel || 'Все франшизы', appliedCityFilter: cityMeta.cityFilter || '' } : {};
        lines.push(headers.map(([field]) => {
            if (Object.prototype.hasOwnProperty.call(appliedValues, field)) return csvEscape(appliedValues[field]);
            const value = typeof record[field] === 'boolean' ? (record[field] ? 'Да' : 'Нет') : record[field];
            return csvEscape(value);
        }).join(';'));
    });
    return `\uFEFF${lines.join('\n')}`;
}


function buildNrpTemplate() {
    return csvService.csvTemplate(
        ['display_number', 'place_name', 'address', 'city', 'reason', 'tracker', 'processing_status'],
        [{ display_number: '12345', place_name: 'Название точки', address: 'Москва, улица 1', city: '76663cd1-710b-490f-aabc-997660fee3f7', reason: 'Сервис', tracker: 'https://tracker.example/task', processing_status: 'new' }]
    );
}

function readBaseRecords() {
    return readJsonFile(BASE_FILE);
}

function saveBaseRecords(records) {
    saveJsonFile(BASE_FILE, records);
}

function mergeIncomingRecord(existing, incoming) {
    return normalizeRecord({
        ...incoming,
        reason: existing?.reason || incoming.reason,
        tracker: existing?.tracker || incoming.tracker,
        status: existing?.status || incoming.status,
        isNew: !existing,
        isImportant: existing?.isImportant || false,
        isTrackerTask: existing?.isTrackerTask || false,
        isObserved: existing?.isObserved || false,
        createdBy: existing?.createdBy || incoming.createdBy
    });
}

function replaceWithIncomingByDisplayNumber(existingRecords, incomingRecords) {
    const existingByDisplay = new Map(existingRecords.map((record) => [record.displayNumber, normalizeRecord(record)]));
    let addedCount = 0;
    const records = incomingRecords.map((incoming) => {
        const existing = existingByDisplay.get(incoming.displayNumber);
        if (!existing) addedCount += 1;
        return mergeIncomingRecord(existing, incoming);
    });
    return { records, addedCount };
}

function appendNewByDisplayNumber(existingRecords, incomingRecords, createdBy) {
    const existing = existingRecords.map(normalizeRecord);
    const seenDisplayNumbers = new Set(existing.map((record) => record.displayNumber).filter(Boolean));
    const added = [];
    let duplicateCount = 0;

    incomingRecords.map(normalizeRecord).forEach((incoming) => {
        if (!incoming.displayNumber) return;
        if (seenDisplayNumbers.has(incoming.displayNumber)) {
            duplicateCount += 1;
            return;
        }

        seenDisplayNumbers.add(incoming.displayNumber);
        added.push(normalizeRecord({
            ...incoming,
            processingStatus: incoming.tracker ? 'tracker' : 'new',
            createdBy
        }));
    });

    return {
        records: [...added, ...existing],
        addedCount: added.length,
        duplicateCount
    };
}

function parseMasterFile() {
    if (!fs.existsSync(MASTER_FILE)) return getVendingsIndex(path.join(process.cwd(), 'data')).rows.map((row) => normalizeRecord({ ...row, city: row.franchiseeId, cellsTotal: row.totalCells }));
    const buffer = fs.readFileSync(MASTER_FILE);
    if (/\.json$/i.test(MASTER_FILE)) {
        const parsed = JSON.parse(decodeBuffer(buffer));
        return Array.isArray(parsed) ? parsed.map(normalizeRecord).filter((record) => record.displayNumber) : [];
    }
    return parseFlexibleBuffer(buffer);
}

async function syncNrpFromMasterJson() {
    const masterRecords = parseMasterFile();
    const masterByDisplay = new Map(masterRecords.map((record) => [record.displayNumber, record]));
    const currentRecords = await readNrpRecords({ includeDeleted: true });
    let updated = 0;
    let skipped = 0;

    const records = currentRecords.map((record) => {
        if (record.deletedAt) return record;
        const master = masterByDisplay.get(record.displayNumber);
        if (!master) {
            skipped += 1;
            return record;
        }
        updated += 1;
        return normalizeRecord({
            ...record,
            franchiseeId: master.franchiseeId,
            city: master.city,
            placeName: master.placeName || record.placeName,
            address: master.address || record.address,
            vendingType: master.vendingType || record.vendingType,
            cellsTotal: master.cellsTotal || record.cellsTotal,
            lastDisconnection: master.lastDisconnection || record.lastDisconnection,
            daysOffline: master.daysOffline || record.daysOffline,
            franchiseeName: master.franchiseeName || record.franchiseeName,
            b2b: master.b2b || record.b2b,
            reportDate: master.reportDate || record.reportDate
        });
    });

    await saveNrpRecords(records);
    return { updated, skipped, total: records.length };
}

module.exports = {
    readNrpRecords,
    saveNrpRecords,
    clearAllRecords,
    getNrpStorageStatus,
    normalizeRecord,
    normalizeProcessingStatus,
    NRP_PROCESSING_STATUSES,
    parseFlexibleBuffer,
    validateNrpCsvHeaders,
    findRecordsMissingRequiredFields,
    toCsv,
    buildNrpTemplate,
    readBaseRecords,
    saveBaseRecords,
    replaceWithIncomingByDisplayNumber,
    appendNewByDisplayNumber,
    sortNrpRecords,
    syncNrpFromMasterJson,
    analyzeImportBuffer
};

