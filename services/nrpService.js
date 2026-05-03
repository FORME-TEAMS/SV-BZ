const fs = require('fs');
const path = require('path');
const { getPool } = require('./db');

const NRP_FILE = path.join(__dirname, '../data/nrp.json');
const NRP_BASE_FILE = path.join(__dirname, '../data/nrp_base.json');
const MASTER_FILE = process.env.MASTER_APPARATUS_FILE || process.env.MASTER_APPARATUS_JSON || path.join(__dirname, '../data/apparatus_master.cvs');

function ensureNrpFile() {
    if (!fs.existsSync(NRP_FILE)) {
        fs.writeFileSync(NRP_FILE, JSON.stringify([], null, 2), 'utf8');
    }
}

function ensureBaseFile() {
    if (!fs.existsSync(NRP_BASE_FILE)) {
        fs.writeFileSync(NRP_BASE_FILE, JSON.stringify([], null, 2), 'utf8');
    }
}

async function readNrpRecords() {
    const pool = await getPool();
    if (pool) {
        const [rows] = await pool.query('SELECT * FROM nrp_records');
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
            reportDate: row.report_date,
            isNew: row.is_new,
            isImportant: row.is_important,
            isTrackerTask: row.is_tracker_task,
            isObserved: row.is_observed
        }));
    }

    ensureNrpFile();
    const raw = fs.readFileSync(NRP_FILE, 'utf8');
    return JSON.parse(raw);
}

async function saveNrpRecords(records) {
    const pool = await getPool();
    if (pool) {
        await pool.query('TRUNCATE TABLE nrp_records');
        if (records.length) {
            const values = records.map((r) => [
                r.displayNumber, r.placeName, r.address, r.vendingType, r.cellsTotal, r.lastDisconnection,
                r.daysOffline, r.franchiseeName, r.b2b, r.reason, r.tracker, r.status, r.reportDate,
                Number(Boolean(r.isNew)), Number(Boolean(r.isImportant)), Number(Boolean(r.isTrackerTask)), Number(Boolean(r.isObserved))
            ]);
            await pool.query(
                `INSERT INTO nrp_records
                (display_number, place_name, address, vending_type, cells_total, last_disconnection, days_offline, franchisee_name, b2b, reason, tracker, status, report_date, is_new, is_important, is_tracker_task, is_observed)
                VALUES ?`,
                [values]
            );
        }
        return;
    }

    fs.writeFileSync(NRP_FILE, JSON.stringify(records, null, 2), 'utf8');
}

function readBaseRecords() {
    ensureBaseFile();
    const raw = fs.readFileSync(NRP_BASE_FILE, 'utf8');
    return JSON.parse(raw);
}

function saveBaseRecords(records) {
    fs.writeFileSync(NRP_BASE_FILE, JSON.stringify(records, null, 2), 'utf8');
}

function normalizeRecord(record) {
    return {
        placeName: (record.placeName || '').trim(),
        address: (record.address || '').trim(),
        displayNumber: (record.displayNumber || '').toString().trim(),
        vendingType: (record.vendingType || '').trim(),
        cellsTotal: (record.cellsTotal || '').toString().trim(),
        lastDisconnection: (record.lastDisconnection || '').trim(),
        daysOffline: (record.daysOffline || '').toString().trim(),
        franchiseeName: (record.franchiseeName || '').trim(),
        b2b: (record.b2b || '').trim(),
        reason: (record.reason || '').trim(),
        tracker: (record.tracker || '').trim(),
        status: (record.status || '').trim().toLowerCase(),
        reportDate: (record.reportDate || '').trim(),
        isNew: Boolean(record.isNew),
        isImportant: Boolean(record.isImportant),
        isTrackerTask: Boolean(record.isTrackerTask),
        isObserved: Boolean(record.isObserved)
    };
}

function parseNrpBuffer(buffer) {
    const raw = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/).filter(line => line.trim());
    if (lines.length < 2) return [];

    const rows = lines.map(line => line.split('\t'));
    return rows.slice(1).map((cols) => normalizeRecord({
        placeName: cols[0],
        displayNumber: cols[1],
        vendingType: cols[2],
        cellsTotal: cols[3],
        lastDisconnection: cols[4],
        daysOffline: cols[5],
        franchiseeName: cols[6],
        b2b: cols[7],
        reason: cols[8],
        tracker: cols[9],
        status: cols[10],
        reportDate: cols[11]
    })).filter(item => item.placeName || item.displayNumber);
}

function detectDelimiter(headerLine = '') {
    if (headerLine.includes('\t')) return '\t';
    if (headerLine.includes(';')) return ';';
    return ',';
}

function splitDelimitedLine(line, delimiter) {
    const values = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        const next = line[i + 1];

        if (ch === '"') {
            if (inQuotes && next === '"') {
                current += '"';
                i += 1;
            } else {
                inQuotes = !inQuotes;
            }
            continue;
        }

        if (ch === delimiter && !inQuotes) {
            values.push(current.trim());
            current = '';
            continue;
        }

        current += ch;
    }

    values.push(current.trim());
    return values.map(v => v.replace(/^"(.*)"$/s, '$1').trim());
}

function findHeaderIndex(headers, variants) {
    const normalized = headers.map(h => (h || '').toString().trim().toLowerCase());
    for (let i = 0; i < normalized.length; i++) {
        const header = normalized[i];
        if (variants.some(v => header === v || header.includes(v))) return i;
    }
    return -1;
}

function toCsv(records) {
    const headers = [
        'PlaceName', 'DisplayNumber', 'VendingType', 'CellsTotal', 'LastDisconnection',
        'DaysOffline', 'FranchiseeName', 'B2B', 'Причина', 'Трекер', 'Status', 'reportDate'
    ];
    const escape = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
    const lines = [headers.join(',')];
    records.forEach((r) => {
        lines.push([
            r.placeName, r.displayNumber, r.vendingType, r.cellsTotal, r.lastDisconnection,
            r.daysOffline, r.franchiseeName, r.b2b, r.reason, r.tracker, r.status, r.reportDate
        ].map(escape).join(','));
    });
    return `\uFEFF${lines.join('\n')}`;
}

function parseFlexibleBuffer(buffer) {
    const raw = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/).filter(line => line.trim());
    if (lines.length < 2) return [];
    const delimiter = detectDelimiter(lines[0]);
    const rows = lines.map(line => splitDelimitedLine(line, delimiter));
    const headers = rows[0];

    const idx = {
        placeName: findHeaderIndex(headers, ['placename', 'place name', 'локация', 'адрес локации', 'адрес', 'название локации', 'place']),
        address: findHeaderIndex(headers, ['адрес']),
        displayNumber: findHeaderIndex(headers, ['аппарат', 'displaynumber', 'display number', 'номер аппарата', 'номер']),
        vendingType: findHeaderIndex(headers, ['vendingtype', 'vending type']),
        cellsTotal: findHeaderIndex(headers, ['cellstotal', 'cells total']),
        lastDisconnection: findHeaderIndex(headers, ['lastdisconnection', 'last disconnection']),
        daysOffline: findHeaderIndex(headers, ['daysoffline', 'days offline', 'дней оффлайн']),
        franchiseeName: findHeaderIndex(headers, ['franchiseename', 'franchisee name', 'название парка']),
        b2b: findHeaderIndex(headers, ['b2b']),
        reason: findHeaderIndex(headers, ['причина', 'reason', 'название локации']),
        tracker: findHeaderIndex(headers, ['трекер', 'tracker']),
        status: findHeaderIndex(headers, ['status', 'статус']),
        reportDate: findHeaderIndex(headers, ['28.04', 'reportdate', 'report date'])
    };

    const hasHeaderMapping = Object.values(idx).some(v => v >= 0);
    const pick = (cols, index, fallbackIndex) => {
        if (index >= 0) return cols[index];
        if (hasHeaderMapping) return '';
        return cols[fallbackIndex];
    };

    return rows.slice(1).map((cols) => {
        const placeName = pick(cols, idx.placeName, 0);

        return normalizeRecord({
        placeName: placeName,
        address: pick(cols, idx.address, -1),
        displayNumber: pick(cols, idx.displayNumber, 1),
        vendingType: pick(cols, idx.vendingType, 2),
        cellsTotal: pick(cols, idx.cellsTotal, 3),
        lastDisconnection: pick(cols, idx.lastDisconnection, 4),
        daysOffline: pick(cols, idx.daysOffline, 5),
        franchiseeName: pick(cols, idx.franchiseeName, 6),
        b2b: pick(cols, idx.b2b, 7),
        reason: pick(cols, idx.reason, 8),
        tracker: pick(cols, idx.tracker, 9),
        status: pick(cols, idx.status, 10),
        reportDate: pick(cols, idx.reportDate, 11)
    });
    }).filter(item => item.placeName || item.displayNumber);
}

function mergeByDisplayNumber(existingRecords, incomingRecords) {
    const existingMap = new Map();
    existingRecords.forEach((r) => {
        const key = (r.displayNumber || '').trim();
        if (key) existingMap.set(key, r);
    });

    let addedCount = 0;
    incomingRecords.forEach((r) => {
        const key = (r.displayNumber || '').trim();
        if (!key) return;
        if (!existingMap.has(key)) {
            existingMap.set(key, { ...r, isNew: true });
            addedCount += 1;
        }
    });

    return {
        records: Array.from(existingMap.values()),
        addedCount
    };
}

function replaceWithIncomingByDisplayNumber(existingRecords, incomingRecords) {
    const existingMap = new Map();
    existingRecords.forEach((r) => {
        const key = (r.displayNumber || '').trim();
        if (key) existingMap.set(key, r);
    });

    let addedCount = 0;
    const nextRecords = [];

    incomingRecords.forEach((incoming) => {
        const key = (incoming.displayNumber || '').trim();
        if (!key) return;
        const current = existingMap.get(key);
        if (!current) {
            nextRecords.push({ ...incoming, isNew: true });
            addedCount += 1;
            return;
        }

        nextRecords.push({
            ...incoming,
            isImportant: Boolean(current.isImportant),
            isNew: Boolean(current.isNew),
            isObserved: Boolean(current.isObserved),
            isTrackerTask: Boolean(current.isTrackerTask)
        });
    });

    return { records: nextRecords, addedCount };
}

function sortNrpRecords(records) {
    return [...records].sort((a, b) => {
        const aRed = Boolean(a.isNew || a.isImportant);
        const bRed = Boolean(b.isNew || b.isImportant);
        if (aRed !== bRed) return aRed ? 1 : -1; // красные внизу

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



function readMasterRecords() {
    if (!fs.existsSync(MASTER_FILE)) return [];
    const ext = path.extname(MASTER_FILE).toLowerCase();
    const raw = fs.readFileSync(MASTER_FILE, 'utf8').replace(/^﻿/, '');

    if (ext === '.json') {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    }

    if (ext === '.csv' || ext === '.cvs' || ext === '.txt') {
        const lines = raw.split(/\r?\n/).filter(Boolean);
        if (lines.length < 2) return [];
        const delimiter = detectDelimiter(lines[0]);
        const rows = lines.map((line) => splitDelimitedLine(line, delimiter));
        const headers = rows[0];
        const idxDisplay = findHeaderIndex(headers, ['displaynumber', 'display number', 'номер аппарата', 'номер']);

        return rows.slice(1).map((cols) => {
            const obj = {};
            headers.forEach((h, i) => { obj[h] = cols[i] || ''; });
            if (idxDisplay >= 0) obj.displayNumber = cols[idxDisplay] || '';
            return obj;
        }).filter((r) => (r.displayNumber || r.DisplayNumber || r.number || '').toString().trim());
    }

    return [];
}

function isFilled(value) {
    return value !== undefined && value !== null && String(value).trim() !== '';
}

async function syncNrpFromMasterJson() {
    const records = await readNrpRecords();
    const master = readMasterRecords();

    const masterByDisplay = new Map();
    master.forEach((item) => {
        const key = String(item.displayNumber || item.DisplayNumber || item.number || '').trim();
        if (key) masterByDisplay.set(key, item);
    });

    const fieldMap = {
        placeName: ['placeName', 'PlaceName', 'name', 'locationName'],
        address: ['address', 'Address', 'locationAddress'],
        vendingType: ['vendingType', 'VendingType', 'type'],
        cellsTotal: ['cellsTotal', 'CellsTotal', 'cellCount'],
        lastDisconnection: ['lastDisconnection', 'LastDisconnection'],
        daysOffline: ['daysOffline', 'DaysOffline'],
        franchiseeName: ['franchiseeName', 'FranchiseeName', 'franchisee'],
        b2b: ['b2b', 'B2B'],
        latitude: ['latitude', 'lat', 'Latitude'],
        longitude: ['longitude', 'lng', 'Longitude']
    };

    let updated = 0;
    let skipped = 0;

    const pickSourceValue = (source, aliases) => {
        for (const key of aliases) {
            if (isFilled(source[key])) return source[key];
        }
        return '';
    };

    const next = records.map((record) => {
        const key = String(record.displayNumber || '').trim();
        const source = masterByDisplay.get(key);
        if (!source) return record;

        const patched = { ...record };
        let changed = false;

        Object.entries(fieldMap).forEach(([targetField, aliases]) => {
            if (isFilled(patched[targetField])) return; // уже заполнено — пропускаем
            const sourceVal = pickSourceValue(source, aliases);
            if (!isFilled(sourceVal)) return;
            patched[targetField] = sourceVal;
            changed = true;
        });

        if (changed) updated += 1;
        else skipped += 1;
        return patched;
    });

    await saveNrpRecords(next);
    return { updated, skipped, total: next.length, source: MASTER_FILE };
}

module.exports = {
    readNrpRecords,
    saveNrpRecords,
    readBaseRecords,
    saveBaseRecords,
    parseNrpBuffer,
    normalizeRecord,
    toCsv,
    parseFlexibleBuffer,
    mergeByDisplayNumber,
    replaceWithIncomingByDisplayNumber,
    sortNrpRecords,
    syncNrpFromMasterJson
};
