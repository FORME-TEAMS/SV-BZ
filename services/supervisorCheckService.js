const fs = require('fs');
const path = require('path');
const bookingsRouter = require('../routes/bookings');
const { readBookings } = require('./csvParser');
const { cityKey } = require('./cityDirectory');

const DEFAULT_STORE_PATH = path.join(__dirname, '../data/supervisor_checks.json');
const CHECK_COLUMNS = ['fio', 'workTime', 'slotStartedAt', 'firstPointAt', 'idleOnSlot', 'supervisorComment', 'actionsTaken'];

function todayIso(now = new Date()) {
    return now.toISOString().slice(0, 10);
}

function emptyStore() {
    return { days: {} };
}

function readStore(storePath = DEFAULT_STORE_PATH) {
    try {
        if (!fs.existsSync(storePath)) return emptyStore();
        const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        return parsed && typeof parsed === 'object' && parsed.days ? parsed : emptyStore();
    } catch (_) {
        return emptyStore();
    }
}

function writeStore(store, storePath = DEFAULT_STORE_PATH) {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    fs.writeFileSync(storePath, JSON.stringify(store, null, 2));
}

function dayKey(date, city = '') {
    return `${date}::${cityKey(city || 'all')}`;
}

function normalizeText(value = '') {
    return String(value || '').trim();
}

function timeRange(booking = {}) {
    const start = String(booking.startTime || '').slice(0, 5);
    const end = String(booking.endTime || '').slice(0, 5);
    return start && end ? `${start} - ${end}` : (start || end || '');
}

function rowKeyFromBooking(booking = {}) {
    return [booking.fullname, booking.date, booking.startTime, booking.endTime, booking.zoneFull || booking.zone].map(normalizeText).join('|');
}

function makeRowFromBooking(booking = {}) {
    return {
        id: rowKeyFromBooking(booking),
        fio: normalizeText(booking.fullname),
        workTime: timeRange(booking),
        polygon: normalizeText(booking.zoneFull || booking.zone),
        slotStartedAt: '',
        firstPointAt: '',
        idleOnSlot: '',
        supervisorComment: '',
        actionsTaken: ''
    };
}

function mergeGeneratedRows(existingRows = [], generatedRows = []) {
    const existingById = new Map(existingRows.map((row) => [row.id, row]));
    return generatedRows.map((generated) => ({ ...generated, ...(existingById.get(generated.id) || {}), fio: generated.fio, workTime: generated.workTime, polygon: generated.polygon }));
}

async function buildRowsFromSchedule(app, { date = todayIso(), roleType = 'engineer', cityScope = [] } = {}) {
    const pool = await bookingsRouter.ensureScheduleTables();
    const cityScopeArray = Array.isArray(cityScope) ? cityScope : [];
    const [allowedZones, allZoneNames] = await Promise.all([
        bookingsRouter.listScheduleZones(roleType, pool, cityScopeArray),
        bookingsRouter.allScheduleZoneNames(pool, cityScopeArray)
    ]);
    const allowedZoneSet = new Set(allowedZones.map((zone) => zone.name));
    const csvPath = await bookingsRouter.resolveBookingsCsvPath(app);
    const bookings = await readBookings(csvPath, { allowedZones: allZoneNames, dates: [date] });
    return bookings
        .filter((booking) => booking.date === date && allowedZoneSet.has(booking.zoneFull))
        .map(makeRowFromBooking)
        .sort((a, b) => a.polygon.localeCompare(b.polygon, 'ru') || a.fio.localeCompare(b.fio, 'ru'));
}

async function ensureSupervisorCheckDay(app, { date = todayIso(), roleType = 'engineer', cityScope = [], force = false } = {}) {
    const storePath = app?.locals?.supervisorChecksPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    const cityLabel = Array.isArray(cityScope) && cityScope.length ? cityScope.join(', ') : 'Все доступные города';
    const key = dayKey(date, cityLabel);
    const current = store.days[key] || { date, city: cityLabel, roleType, rows: [], generatedAt: '' };
    const generatedRows = await buildRowsFromSchedule(app, { date, roleType, cityScope });
    const shouldRefresh = force || !current.generatedAt;
    const rows = shouldRefresh ? mergeGeneratedRows(current.rows, generatedRows) : current.rows;
    store.days[key] = {
        date,
        city: cityLabel,
        roleType,
        generatedAt: shouldRefresh ? new Date().toISOString() : current.generatedAt,
        rows
    };
    writeStore(store, storePath);
    return store.days[key];
}

function updateSupervisorCheckRow(app, { date, city = 'Все доступные города', rowId, patch = {} } = {}) {
    const storePath = app?.locals?.supervisorChecksPath || DEFAULT_STORE_PATH;
    const store = readStore(storePath);
    const key = dayKey(date, city);
    const day = store.days[key];
    if (!day) throw new Error('Таблица проверки за день не сформирована');
    const row = day.rows.find((item) => item.id === rowId);
    if (!row) throw new Error('Строка проверки не найдена');
    CHECK_COLUMNS.forEach((column) => {
        if (Object.prototype.hasOwnProperty.call(patch, column)) row[column] = normalizeText(patch[column]);
    });
    day.updatedAt = new Date().toISOString();
    writeStore(store, storePath);
    return row;
}

module.exports = { CHECK_COLUMNS, DEFAULT_STORE_PATH, todayIso, ensureSupervisorCheckDay, updateSupervisorCheckRow, buildRowsFromSchedule };
