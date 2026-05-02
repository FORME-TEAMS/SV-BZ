const fs = require('fs');
const path = require('path');

const NRP_FILE = path.join(__dirname, '../data/nrp.json');
const NRP_BASE_FILE = path.join(__dirname, '../data/nrp_base.json');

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

function readNrpRecords() {
    ensureNrpFile();
    const raw = fs.readFileSync(NRP_FILE, 'utf8');
    return JSON.parse(raw);
}

function saveNrpRecords(records) {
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
    sortNrpRecords
};
