const fs = require('fs');
const path = require('path');
const bookingsRouter = require('../routes/bookings');

const DEFAULT_STORE_PATH = path.join(__dirname, '../data/schedule_generator.json');
const CENTRAL_POLYGONS = ['Пушкинская', 'Тверская', 'Площадь Революции', 'Белорусская', 'Аэропорт', 'Динамо'];
const WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0];

function readStore(storePath = DEFAULT_STORE_PATH) {
    try {
        if (!fs.existsSync(storePath)) return { workers: [] };
        const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        return parsed && Array.isArray(parsed.workers) ? parsed : { workers: [] };
    } catch (_) {
        return { workers: [] };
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
    const polygonNames = polygons.map((polygon) => normalizeText(polygon.name || polygon.shortName || polygon)).filter(Boolean);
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
                assignments.push({ fio: worker.fio, polygon: priority, source: 'priority' });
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
            assignments.push({ fio: worker.fio, polygon, source: worker.priorityPolygon ? 'central-priority-busy' : 'central-free' });
            busyPolygons.add(polygon);
        }

        for (const worker of stillUnassigned) {
            const freePolygon = polygonNames.find((polygon) => !busyPolygons.has(polygon) && !centralSet.has(polygon));
            if (freePolygon) {
                assignments.push({ fio: worker.fio, polygon: freePolygon, source: worker.priorityPolygon ? 'priority-busy' : 'free' });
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

async function listGeneratorPolygons(roleType = 'courier') {
    const zones = await bookingsRouter.listScheduleZones(roleType, null, []);
    return zones.map((zone) => ({ id: zone.id, name: zone.name, shortName: zone.shortName || zone.name, roleType: zone.roleType }));
}

module.exports = {
    CENTRAL_POLYGONS,
    DEFAULT_STORE_PATH,
    readStore,
    upsertWorker,
    deleteWorker,
    generateSchedule,
    listGeneratorPolygons
};
