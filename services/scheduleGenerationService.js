const fs = require('fs');
const path = require('path');
const bookingsRouter = require('../routes/bookings');

const DEFAULT_STORE_PATH = path.join(__dirname, '../data/schedule_generator.json');
const CENTRAL_POLYGONS = ['Пушкинская', 'Тверская', 'Площадь Революции', 'Белорусская', 'Аэропорт', 'Динамо'];
const WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0];

function readStore(storePath = DEFAULT_STORE_PATH) {
    try {
        if (!fs.existsSync(storePath)) return { workers: [], polygons: [] };
        const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        return parsed && Array.isArray(parsed.workers) ? { workers: parsed.workers, polygons: Array.isArray(parsed.polygons) ? parsed.polygons : [] } : { workers: [], polygons: [] };
    } catch (_) {
        return { workers: [], polygons: [] };
    }
}

function writeStore(store, storePath = DEFAULT_STORE_PATH) {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    fs.writeFileSync(storePath, JSON.stringify(store, null, 2));
}

function normalizeText(value = '') {
    return String(value || '').trim();
}

function normalizeWeekDays(value = []) {
    return Array.from(new Set((Array.isArray(value) ? value : [])
        .map((day) => Number(day))
        .filter((day) => WEEK_DAYS.includes(day))));
}

function normalizeCycle(value, fallback) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 && number <= 31 ? number : fallback;
}

function addDays(date, days) {
    const next = new Date(date.getTime());
    next.setUTCDate(next.getUTCDate() + days);
    return next;
}

function toIsoDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return new Date().toISOString().slice(0, 10);
    return value;
}

function datesFrom(start, days = 7) {
    const [year, month, day] = toIsoDate(start).split('-').map(Number);
    const startDate = new Date(Date.UTC(year, month - 1, day));
    return Array.from({ length: Math.min(Math.max(Number(days) || 7, 1), 31) }, (_, index) => addDays(startDate, index).toISOString().slice(0, 10));
}

function upsertWorker(app, payload = {}) {
    const storePath = app?.locals?.scheduleGeneratorPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    const fio = normalizeText(payload.fio);
    if (!fio) throw new Error('ФИО обязательно');
    const id = normalizeText(payload.id) || `worker-${Date.now()}`;
    const worker = {
        id,
        fio,
        contractorId: normalizeText(payload.contractorId),
        startTime: normalizeText(payload.startTime) || '10:00:00',
        durationHours: normalizeCycle(payload.durationHours, 12),
        vehicleType: normalizeText(payload.vehicleType),
        specializationName: normalizeText(payload.specializationName) || 'Инженер-курьер_МСК',
        vendorId: normalizeText(payload.vendorId),
        priorityPolygon: normalizeText(payload.priorityPolygon),
        scheduleMode: payload.scheduleMode === 'cycle' ? 'cycle' : 'weekDays',
        weekDays: normalizeWeekDays(payload.weekDays),
        cycleWorkDays: normalizeCycle(payload.cycleWorkDays, 2),
        cycleOffDays: normalizeCycle(payload.cycleOffDays, 2),
        cycleStartDate: toIsoDate(payload.cycleStartDate)
    };
    const existingIndex = store.workers.findIndex((item) => item.id === id);
    if (existingIndex >= 0) store.workers[existingIndex] = worker;
    else store.workers.push(worker);
    writeStore(store, storePath);
    return worker;
}

function deleteWorker(app, workerId) {
    const storePath = app?.locals?.scheduleGeneratorPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    store.workers = store.workers.filter((worker) => worker.id !== workerId);
    writeStore(store, storePath);
}

function daysBetween(startDate, date) {
    const start = new Date(`${toIsoDate(startDate)}T00:00:00.000Z`);
    const current = new Date(`${toIsoDate(date)}T00:00:00.000Z`);
    return Math.floor((current - start) / 86400000);
}


function upsertPolygon(app, payload = {}) {
    const storePath = app?.locals?.scheduleGeneratorPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    const name = normalizeText(payload.name || payload.shortName || payload.locationName);
    const polygonId = normalizeText(payload.polygonId || payload.id);
    if (!name) throw new Error('Название полигона обязательно');
    const id = polygonId || `polygon-local-${Date.now()}`;
    const polygon = {
        id,
        polygonId: id,
        name,
        shortName: normalizeText(payload.shortName) || name,
        locationName: normalizeText(payload.locationName),
        vehicleType: normalizeText(payload.vehicleType),
        capacityBatteries: normalizeText(payload.capacityBatteries),
        capacityScooters: normalizeText(payload.capacityScooters)
    };
    const existingIndex = store.polygons.findIndex((item) => item.id === id || item.polygonId === id || item.name === name);
    if (existingIndex >= 0) store.polygons[existingIndex] = polygon;
    else store.polygons.push(polygon);
    writeStore(store, storePath);
    return polygon;
}

function deletePolygon(app, polygonId) {
    const storePath = app?.locals?.scheduleGeneratorPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    store.polygons = store.polygons.filter((polygon) => polygon.id !== polygonId && polygon.polygonId !== polygonId);
    writeStore(store, storePath);
}

async function copyCourierPolygonsToStore(app, roleType = 'courier') {
    const storePath = app?.locals?.scheduleGeneratorPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    const zones = await bookingsRouter.listScheduleZones(roleType, null, []);
    const existing = new Set(store.polygons.map((polygon) => polygon.name));
    zones.forEach((zone) => {
        const name = normalizeText(zone.name);
        if (!name || existing.has(name)) return;
        store.polygons.push({ id: String(zone.id || name), polygonId: '', name, shortName: zone.shortName || name, locationName: '', vehicleType: '', capacityBatteries: '', capacityScooters: '' });
        existing.add(name);
    });
    writeStore(store, storePath);
    return store.polygons;
}

function workerWorksOn(worker, date) {
    if (worker.scheduleMode === 'cycle') {
        const workDays = normalizeCycle(worker.cycleWorkDays, 2);
        const offDays = normalizeCycle(worker.cycleOffDays, 2);
        const cycleLength = workDays + offDays;
        const offset = ((daysBetween(worker.cycleStartDate, date) % cycleLength) + cycleLength) % cycleLength;
        return offset < workDays;
    }
    const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    return normalizeWeekDays(worker.weekDays).includes(day);
}

function generateSchedule({ workers = [], polygons = [], start, days = 7, centralPolygons = CENTRAL_POLYGONS } = {}) {
    const dates = datesFrom(start, days);
    const polygonItems = polygons.map((polygon) => ({ ...polygon, name: normalizeText(polygon.name || polygon.shortName || polygon) })).filter((polygon) => polygon.name);
    const polygonNames = polygonItems.map((polygon) => polygon.name);
    const centralSet = new Set(centralPolygons.map(normalizeText));
    const rows = dates.map((date) => {
        const assignments = [];
        const warnings = [];
        const busyPolygons = new Set();
        const working = workers.filter((worker) => workerWorksOn(worker, date));
        const unassigned = [];

        for (const worker of working) {
            const priority = normalizeText(worker.priorityPolygon);
            if (priority && polygonNames.includes(priority) && !busyPolygons.has(priority)) {
                assignments.push({ fio: worker.fio, worker, polygon: priority, polygonData: polygonItems.find((item) => item.name === priority), source: 'priority' });
                busyPolygons.add(priority);
            } else {
                unassigned.push(worker);
            }
        }

        const stillUnassigned = [...unassigned];
        for (const central of centralPolygons) {
            const polygon = normalizeText(central);
            if (!polygonNames.includes(polygon) || busyPolygons.has(polygon)) continue;
            const worker = stillUnassigned.shift();
            if (!worker) break;
            assignments.push({ fio: worker.fio, worker, polygon, polygonData: polygonItems.find((item) => item.name === polygon), source: worker.priorityPolygon ? 'central-priority-busy' : 'central-free' });
            busyPolygons.add(polygon);
        }

        for (const worker of stillUnassigned) {
            const freePolygon = polygonNames.find((polygon) => !busyPolygons.has(polygon) && !centralSet.has(polygon));
            if (freePolygon) {
                assignments.push({ fio: worker.fio, worker, polygon: freePolygon, polygonData: polygonItems.find((item) => item.name === freePolygon), source: worker.priorityPolygon ? 'priority-busy' : 'free' });
                busyPolygons.add(freePolygon);
            } else {
                warnings.push({ type: 'no-free-polygon', fio: worker.fio, message: `${worker.fio}: нет свободного полигона на ${date}` });
            }
        }

        const emptyPolygons = polygonNames.filter((polygon) => !busyPolygons.has(polygon));
        for (const polygon of emptyPolygons) {
            warnings.push({ type: 'empty-polygon', polygon, message: `${date}: нет сотрудника на полигоне — ${polygon}` });
        }

        for (const central of centralPolygons) {
            const polygon = normalizeText(central);
            if (polygonNames.includes(polygon) && !busyPolygons.has(polygon)) {
                warnings.push({ type: 'central-empty', polygon, message: `${date}: центральный полигон пустой — ${polygon}` });
            }
        }

        return { date, assignments, warnings, emptyPolygons };
    });
    return { dates, centralPolygons, polygons: polygonNames, rows };
}

async function listGeneratorPolygons(roleType = 'courier', app = null) {
    const store = readStore(app?.locals?.scheduleGeneratorPath);
    if (store.polygons.length) return store.polygons;
    const zones = await bookingsRouter.listScheduleZones(roleType, null, []);
    return zones.map((zone) => ({ id: String(zone.id || zone.name), polygonId: '', name: zone.name, shortName: zone.shortName || zone.name, locationName: '', vehicleType: '', capacityBatteries: '', capacityScooters: '', roleType: zone.roleType }));
}

function formatRuDate(isoDate) {
    const [year, month, day] = String(isoDate || '').split('-');
    return `${day}.${month}.${year}`;
}

function buildExportRows(schedule) {
    const headerRu = ['Айди лавки', 'Адрес (не обязательно)', 'Дата', 'Время старта. Местное время', 'Продолжительность часы', 'Тип средства: car/scooter', 'Количество исполнителей', '', '', 'Имя специализации', 'Вендор', 'Имя исполнителя'];
    const header = ['polygon_id', 'location_name', 'date', 'start', 'duration', 'vehicle_type', 'performers_num', 'capacity_batteries', 'capacity_scooters', 'specialization_name', 'vendor_id', 'contractor_id'];
    const rows = [headerRu, header];
    (schedule?.rows || []).forEach((day) => {
        (day.assignments || []).forEach((assignment) => {
            const worker = assignment.worker || {};
            const polygon = assignment.polygonData || {};
            rows.push([
                polygon.polygonId || polygon.id || assignment.polygon,
                polygon.locationName || '',
                formatRuDate(day.date),
                worker.startTime || '10:00:00',
                worker.durationHours || 12,
                worker.vehicleType || polygon.vehicleType || '',
                1,
                polygon.capacityBatteries || '',
                polygon.capacityScooters || '',
                worker.specializationName || 'Инженер-курьер_МСК',
                worker.vendorId || '',
                worker.contractorId || ''
            ]);
        });
    });
    return rows;
}

function buildExportTsv(schedule) {
    return buildExportRows(schedule).map((row) => row.map((cell) => String(cell ?? '').replace(/\t/g, ' ').replace(/\r?\n/g, ' ')).join('\t')).join('\n');
}

function escapeXml(value) {
    return String(value ?? '').replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[char]));
}

function columnName(index) {
    let name = '';
    let current = index + 1;
    while (current > 0) {
        const modulo = (current - 1) % 26;
        name = String.fromCharCode(65 + modulo) + name;
        current = Math.floor((current - modulo) / 26);
    }
    return name;
}

function worksheetXml(rows) {
    const body = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((cell, cellIndex) => {
        const ref = `${columnName(cellIndex)}${rowIndex + 1}`;
        return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(cell)}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
}

function crc32(buffer) {
    let crc = -1;
    for (const byte of buffer) {
        crc ^= byte;
        for (let index = 0; index < 8; index += 1) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
    }
    return (crc ^ -1) >>> 0;
}

function dosDateTime(date = new Date()) {
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
    const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    return { dosTime, dosDate };
}

function createZip(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;
    const { dosTime, dosDate } = dosDateTime();
    files.forEach(({ name, content }) => {
        const nameBuffer = Buffer.from(name);
        const contentBuffer = Buffer.from(content);
        const checksum = crc32(contentBuffer);
        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(0, 8);
        localHeader.writeUInt16LE(dosTime, 10);
        localHeader.writeUInt16LE(dosDate, 12);
        localHeader.writeUInt32LE(checksum, 14);
        localHeader.writeUInt32LE(contentBuffer.length, 18);
        localHeader.writeUInt32LE(contentBuffer.length, 22);
        localHeader.writeUInt16LE(nameBuffer.length, 26);
        localHeader.writeUInt16LE(0, 28);
        localParts.push(localHeader, nameBuffer, contentBuffer);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(0, 10);
        centralHeader.writeUInt16LE(dosTime, 12);
        centralHeader.writeUInt16LE(dosDate, 14);
        centralHeader.writeUInt32LE(checksum, 16);
        centralHeader.writeUInt32LE(contentBuffer.length, 20);
        centralHeader.writeUInt32LE(contentBuffer.length, 24);
        centralHeader.writeUInt16LE(nameBuffer.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);
        centralParts.push(centralHeader, nameBuffer);
        offset += localHeader.length + nameBuffer.length + contentBuffer.length;
    });
    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    end.writeUInt16LE(0, 20);
    return Buffer.concat([...localParts, ...centralParts, end]);
}

function buildExportXlsxBuffer(schedule) {
    const rows = buildExportRows(schedule);
    return createZip([
        { name: '[Content_Types].xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
        { name: '_rels/.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
        { name: 'xl/workbook.xml', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="schedule" sheetId="1" r:id="rId1"/></sheets></workbook>' },
        { name: 'xl/_rels/workbook.xml.rels', content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
        { name: 'xl/worksheets/sheet1.xml', content: worksheetXml(rows) }
    ]);
}

module.exports = {
    CENTRAL_POLYGONS,
    DEFAULT_STORE_PATH,
    readStore,
    upsertWorker,
    deleteWorker,
    upsertPolygon,
    deletePolygon,
    copyCourierPolygonsToStore,
    generateSchedule,
    listGeneratorPolygons,
    buildExportRows,
    buildExportTsv,
    buildExportXlsxBuffer
};
