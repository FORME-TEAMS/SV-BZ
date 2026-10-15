const { franchiseeName } = require('../services/franchiseDirectory');
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { validateScheduleWorkerPayload } = require('../services/requestValidation');
const { readBookings } = require('../services/csvParser');
const { getPool } = require('../services/db');
const { canManageUsers, cityScopeForQuery, canAccessCity } = require('../services/authService');
const { ZONES_BY_ROLE, getAllowedZonesByRole, getShortZoneName, normalizeZone } = require('../config/zones');
const { cityKey } = require('../services/cityDirectory');
const DEFAULT_SCHEDULE_WORKERS = require('../config/defaultScheduleWorkers');
const { findNewestLocalWorkshiftsFile, getRemoteWorkshiftsUrl, findNewestRemoteWorkshiftsFile, downloadRemoteWorkshiftsFile, fileMeta } = require('../services/workshiftsSource');
const { recordCityScopeDenied } = require('../services/observability');

function toDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const [, year, month, day] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return Number.isNaN(date.getTime()) ? null : date;
}

function formatIsoDate(date) {
    return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
    const next = new Date(date.getTime());
    next.setUTCDate(next.getUTCDate() + days);
    return next;
}

function normalizeRoleType(roleType) {
    return roleType === 'engineer' ? 'engineer' : 'courier';
}

function timeRange(booking) {
    const start = String(booking.startTime || '').slice(0, 5);
    const end = String(booking.endTime || '').slice(0, 5);
    if (start && end) return `${start}–${end}`;
    return start || end || '';
}

function roleLabel(roleType) {
    return roleType === 'engineer' ? 'Муверы/инженеры' : 'Курьеры';
}


function normalizeWorkerName(name) {
    return String(name || '')
        .replace(/^увол(ен|ился)\s+/i, '')
        .replace(/[CС]/g, 'с')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[^a-zа-я0-9\s]/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function nameTokens(name) {
    return normalizeWorkerName(name).split(' ').filter((token) => token.length > 1);
}

function workerFromDefaultName(name, index) {
    return {
        id: `seed-${index + 1}`,
        fullname: name,
        roleType: 'engineer',
        isActive: true,
        source: 'seed'
    };
}

function rowToWorker(row) {
    return {
        id: row.id,
        fullname: row.fullname,
        roleType: row.role_type,
        isActive: Boolean(row.is_active),
        source: 'db'
    };
}

function rowToZone(row) {
    return {
        id: row.id,
        name: row.name,
        shortName: getShortZoneName(row.name),
        roleType: row.role_type,
        city: cityKey(row.city || '76663cd1-710b-490f-aabc-997660fee3f7'),
        isActive: Boolean(row.is_active),
        source: 'db'
    };
}

function defaultZones(roleType) {
    return getAllowedZonesByRole(roleType).map((name, index) => ({
        id: `seed-zone-${roleType}-${index + 1}`,
        name: normalizeZone(name),
        shortName: getShortZoneName(name),
        roleType,
        city: '76663cd1-710b-490f-aabc-997660fee3f7',
        isActive: true,
        source: 'seed'
    }));
}

function valuesPlaceholders(rows, columns) {
    return rows.map(() => `(${Array.from({ length: columns }, () => '?').join(', ')})`).join(', ');
}

function flattenRows(rows) {
    return rows.flatMap((row) => row);
}

function normalizeCityFilter(value) {
    return cityKey(value);
}

function cityScopeLabel(scope = []) {
    return Array.isArray(scope) && scope.length ? scope.map(franchiseeName).join(', ') : 'Все франшизы';
}

function scheduleCityMeta(req, scope = cityScopeFromRequest(req)) {
    const cityFilter = normalizeCityFilter(req.query.city);
    const safeScope = Array.isArray(scope) ? scope : [];
    return { cityScope: safeScope, cityScopeLabel: cityFilter ? franchiseeName(cityFilter) : cityScopeLabel(safeScope), cityFilter };
}

function recordBookingsCityScopeDenied(req, city, route = req.route?.path || req.path || req.originalUrl || 'unknown') {
    recordCityScopeDenied({
        module: 'bookings',
        route,
        city,
        user: req.authUser?.login || req.authUser?.username || ''
    });
}

function cityScopeFromRequest(req) {
    const requestedCity = normalizeCityFilter(req.query.city);
    if (requestedCity) {
        if (!canAccessCity(req.authUser, requestedCity)) {
            recordBookingsCityScopeDenied(req, requestedCity);
            return null;
        }
        return [requestedCity];
    }
    return cityScopeForQuery(req.authUser);
}

function zoneCityAllowed(zone, cityScope = []) {
    if (!Array.isArray(cityScope) || !cityScope.length) return true;
    const allowed = new Set(cityScope.map(cityKey));
    return allowed.has(cityKey(zone.city || '76663cd1-710b-490f-aabc-997660fee3f7'));
}

function addCityScopeWhere(where, params, cityScope = []) {
    if (!Array.isArray(cityScope) || !cityScope.length) return;
    // Read the three explicit historical city values until installation data
    // has been migrated. API identities and permission checks remain UUIDs.
    const historical = new Map([
        ['76663cd1-710b-490f-aabc-997660fee3f7', 'Москва'],
        ['77058ee0-dccc-4341-96bd-0d2f13951df4', 'Санкт-Петербург'],
        ['d6292266-0163-443d-ba68-ae5250b15fe2', 'Сочи']
    ]);
    const values = [...new Set(cityScope.flatMap(value => {
        const id = cityKey(value);
        return [id, historical.get(id)].filter(Boolean);
    }))];
    where.push(`city IN (${values.map(() => '?').join(', ')})`);
    params.push(...values);
}

async function ensureScheduleZoneTable(pool) {
    await pool.query(`CREATE TABLE IF NOT EXISTS schedule_zones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        normalized_name VARCHAR(255) NOT NULL UNIQUE,
        role_type VARCHAR(32) NOT NULL DEFAULT 'engineer',
        city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_schedule_zones_role_active (role_type, is_active),
        INDEX idx_schedule_zones_city_active (city, is_active),
        INDEX idx_schedule_zones_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

    const [zoneColumns] = await pool.query('SHOW COLUMNS FROM schedule_zones');
    const existingZoneColumns = new Set(zoneColumns.map((column) => column.Field));
    if (!existingZoneColumns.has('city')) {
        await pool.query("ALTER TABLE schedule_zones ADD COLUMN city VARCHAR(128) NOT NULL DEFAULT '76663cd1-710b-490f-aabc-997660fee3f7' AFTER role_type");
    }

    const zoneRows = Object.entries(ZONES_BY_ROLE).flatMap(([roleType, zones]) => zones.map((zone) => {
        const normalizedZone = normalizeZone(zone);
        return [normalizedZone, normalizeWorkerName(normalizedZone), roleType, '76663cd1-710b-490f-aabc-997660fee3f7'];
    }));
    if (zoneRows.length) {
        await pool.query(
            `INSERT IGNORE INTO schedule_zones (name, normalized_name, role_type, city, is_active)
             VALUES ${valuesPlaceholders(zoneRows, 4).replace(/\)/g, ', 1)')}`,
            flattenRows(zoneRows)
        );
    }
}

const scheduleTablePromises = new WeakMap();
async function ensureScheduleTables() {
    const pool = await getPool();
    if (!pool) return null;
    let ready = scheduleTablePromises.get(pool);
    if (!ready) {
        ready = initializeScheduleTables(pool).catch(error => { scheduleTablePromises.delete(pool); throw error; });
        scheduleTablePromises.set(pool, ready);
    }
    await ready;
    return pool;
}
async function initializeScheduleTables(pool) {

    await ensureScheduleZoneTable(pool);

    await pool.query(`CREATE TABLE IF NOT EXISTS schedule_workers (
        id INT AUTO_INCREMENT PRIMARY KEY,
        fullname VARCHAR(255) NOT NULL,
        normalized_name VARCHAR(255) NOT NULL UNIQUE,
        role_type VARCHAR(32) NOT NULL DEFAULT 'engineer',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_schedule_workers_role_active (role_type, is_active),
        INDEX idx_schedule_workers_name (fullname)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

    await pool.query(`CREATE TABLE IF NOT EXISTS schedule_day_statuses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        worker_id INT NOT NULL,
        work_date DATE NOT NULL,
        status VARCHAR(32) NOT NULL,
        start_time VARCHAR(16) NULL,
        end_time VARCHAR(16) NULL,
        zone_id INT NULL,
        zone_name VARCHAR(255) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_schedule_day_status (worker_id, work_date),
        INDEX idx_schedule_day_status_date (work_date),
        CONSTRAINT fk_schedule_day_status_worker FOREIGN KEY (worker_id) REFERENCES schedule_workers(id)
            ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

    const [statusColumns] = await pool.query('SHOW COLUMNS FROM schedule_day_statuses');
    const existingStatusColumns = new Set(statusColumns.map((column) => column.Field));
    const scheduleStatusColumns = [
        ['start_time', "ALTER TABLE schedule_day_statuses ADD COLUMN start_time VARCHAR(16) NULL AFTER status"],
        ['end_time', "ALTER TABLE schedule_day_statuses ADD COLUMN end_time VARCHAR(16) NULL AFTER start_time"],
        ['zone_id', "ALTER TABLE schedule_day_statuses ADD COLUMN zone_id INT NULL AFTER end_time"],
        ['zone_name', "ALTER TABLE schedule_day_statuses ADD COLUMN zone_name VARCHAR(255) NULL AFTER zone_id"]
    ];
    for (const [column, statement] of scheduleStatusColumns) {
        if (!existingStatusColumns.has(column)) await pool.query(statement);
    }

    const workerRows = DEFAULT_SCHEDULE_WORKERS.map((fullname) => [fullname.trim(), normalizeWorkerName(fullname)]);
    if (workerRows.length) {
        await pool.query(
            `INSERT IGNORE INTO schedule_workers (fullname, normalized_name, role_type, is_active)
             VALUES ${valuesPlaceholders(workerRows, 2).replace(/\)/g, ", 'engineer', 1)")}`,
            flattenRows(workerRows)
        );
    }

    return pool;
}

async function listScheduleWorkers(roleType = 'engineer', existingPool = null) {
    const normalizedRole = normalizeRoleType(roleType);
    const pool = existingPool || await ensureScheduleTables();
    if (!pool) return DEFAULT_SCHEDULE_WORKERS.map(workerFromDefaultName).filter((worker) => worker.roleType === normalizedRole);

    const [rows] = await pool.query(
        `SELECT id, fullname, role_type, is_active
         FROM schedule_workers
         WHERE role_type = ? AND is_active = 1
         ORDER BY fullname ASC`,
        [normalizedRole]
    );
    return rows.map(rowToWorker);
}

async function listScheduleZones(roleType = 'engineer', existingPool = null, cityScope = []) {
    const normalizedRole = normalizeRoleType(roleType);
    const pool = existingPool || await ensureScheduleTables();
    if (!pool) {
        const zones = roleType === 'all' ? ['courier', 'engineer'].flatMap((item) => defaultZones(item)) : defaultZones(normalizedRole);
        return zones.filter((zone) => zoneCityAllowed(zone, cityScope));
    }

    const where = ['is_active = 1'];
    const params = [];
    addCityScopeWhere(where, params, cityScope);
    if (roleType !== 'all') {
        where.push('role_type = ?');
        params.push(normalizedRole);
    }

    const [rows] = await pool.query(
        `SELECT id, name, role_type, city, is_active
         FROM schedule_zones
         WHERE ${where.join(' AND ')}
         ORDER BY role_type ASC, name ASC`,
        params
    );
    return rows.map(rowToZone);
}

async function allowedZoneNames(roleType = 'engineer', existingPool = null, cityScope = []) {
    return (await listScheduleZones(roleType, existingPool, cityScope)).map((zone) => normalizeZone(zone.name));
}

async function allScheduleZoneNames(existingPool = null, cityScope = []) {
    const pool = existingPool || await ensureScheduleTables();
    if (!pool) return Array.from(new Set(['courier', 'engineer'].flatMap((roleType) => defaultZones(roleType).filter((zone) => zoneCityAllowed(zone, cityScope)).map((zone) => normalizeZone(zone.name)))));
    const where = ['is_active = 1'];
    const params = [];
    addCityScopeWhere(where, params, cityScope);
    const [rows] = await pool.query(
        `SELECT name
         FROM schedule_zones
         WHERE ${where.join(' AND ')}`,
        params
    );
    return Array.from(new Set(rows.map((row) => normalizeZone(row.name))));
}

async function listScheduleStatuses(workerIds, dates, existingPool = null) {
    const numericWorkerIds = workerIds.map(Number).filter((id) => Number.isInteger(id) && id > 0);
    if (!numericWorkerIds.length || !dates.length) return new Map();
    const pool = existingPool || await ensureScheduleTables();
    if (!pool) return new Map();

    const [rows] = await pool.query(
        `SELECT worker_id, DATE_FORMAT(work_date, '%Y-%m-%d') AS work_date, status, start_time, end_time, zone_id, zone_name
         FROM schedule_day_statuses
         WHERE worker_id IN (?) AND work_date IN (?)`,
        [numericWorkerIds, dates]
    );
    const statuses = new Map();
    rows.forEach((row) => statuses.set(`${row.worker_id}:${row.work_date}`, {
        status: row.status,
        label: statusLabel(row.status),
        startTime: row.start_time || '',
        endTime: row.end_time || '',
        timeRange: row.start_time && row.end_time ? `${String(row.start_time).slice(0, 5)}–${String(row.end_time).slice(0, 5)}` : '',
        zoneId: row.zone_id || null,
        zoneName: row.zone_name || ''
    }));
    return statuses;
}

function buildWorkerSearchIndex(workers) {
    return workers.map((worker) => ({ worker, tokens: nameTokens(worker.fullname) })).filter((entry) => entry.tokens.length);
}

function findWorkerForBooking(booking, workerIndex) {
    const bookingTokens = new Set(nameTokens(booking.fullname));
    let best = null;
    for (const entry of workerIndex) {
        const matched = entry.tokens.filter((token) => bookingTokens.has(token)).length;
        const strongMatch = entry.tokens.length <= 1 ? matched === 1 : matched >= Math.min(entry.tokens.length, 2);
        if (!strongMatch) continue;
        if (!best || matched > best.matched || entry.tokens.length > best.tokens.length) best = { worker: entry.worker, matched, tokens: entry.tokens };
    }
    return best?.worker || null;
}

function emptyDays(dates) {
    return Object.fromEntries(dates.map((date) => [date, []]));
}

function statusLabel(status) {
    if (status === 'working') return 'Рабочий';
    return 'Выходной';
}

function requireAdmin(req, res) {
    if (canManageUsers(req.authUser)) return true;
    res.status(403).json({ error: 'Недостаточно прав: нужны права администратора' });
    return false;
}

function rememberCsvSource(app, payload) {
    const meta = fileMeta(payload.path);
    app.locals.workshiftsSourceStatus = {
        source: payload.source,
        label: payload.label,
        remoteUrl: payload.remoteUrl || getRemoteWorkshiftsUrl() || '',
        cachedFrom: payload.cachedFrom || '',
        error: payload.error || '',
        checkedAt: new Date().toISOString(),
        file: meta
    };
    if (meta.exists) {
        app.locals.lastResolvedCsvPath = payload.path;
        app.locals.lastResolvedCsvSource = payload.source === 'cache' ? (payload.cachedFrom || 'cache') : payload.source;
    }
    return app.locals.workshiftsSourceStatus;
}

async function resolveBookingsCsvPath(app) {
    const fallback = app.locals.csvPath || path.join(__dirname, '../data/bookings.csv');
    const remoteUrl = getRemoteWorkshiftsUrl();

    try {
        const localPath = findNewestLocalWorkshiftsFile(app);
        if (localPath) {
            rememberCsvSource(app, { source: 'local', label: 'Локальный workshifts CSV', path: localPath, remoteUrl });
            return localPath;
        }

        if (remoteUrl) {
            const cachedPath = app.locals.remoteWorkshiftsMeta?.path || app.locals.lastResolvedCsvPath;
            const age = Date.now() - (app.locals.remoteWorkshiftsMeta?.checkedAt || 0);
            if (cachedPath && fs.existsSync(cachedPath)) {
                if (age > 60000) void require('../services/workshiftsSource').refreshRemoteWorkshifts(app).catch(() => {});
                rememberCsvSource(app, { source: 'cache', label: 'Последний успешный удалённый график', path: cachedPath, remoteUrl, cachedFrom: 'remote', error: app.locals.lastWorkshiftsSourceError || '' });
                app.locals.workshiftsSourceStatus.ageSeconds = Math.max(0, Math.round(age / 1000));
                return cachedPath;
            }
            const remotePath = await require('../services/workshiftsSource').refreshRemoteWorkshifts(app);
            rememberCsvSource(app, { source: 'remote', label: 'Удалённый график', path: remotePath, remoteUrl });
            return remotePath;

        }
    } catch (e) {
        console.error('Ошибка поиска workshifts файла:', e.message);
        app.locals.lastWorkshiftsSourceError = e.message;
    }

    if (app.locals.lastResolvedCsvPath && fs.existsSync(app.locals.lastResolvedCsvPath)) {
        rememberCsvSource(app, {
            source: 'cache',
            label: 'Кэшированный workshifts CSV',
            path: app.locals.lastResolvedCsvPath,
            remoteUrl,
            cachedFrom: app.locals.lastResolvedCsvSource || 'cache',
            error: app.locals.lastWorkshiftsSourceError || ''
        });
        return app.locals.lastResolvedCsvPath;
    }

    rememberCsvSource(app, {
        source: 'fallback',
        label: 'Fallback bookings.csv',
        path: fallback,
        remoteUrl,
        error: app.locals.lastWorkshiftsSourceError || ''
    });
    return fallback;
}


router.get('/source', async (req, res) => {
    try {
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к выбранной франшизе' });
        await resolveBookingsCsvPath(req.app);
        res.json({ ...(req.app.locals.workshiftsSourceStatus || { source: 'unknown', file: fileMeta('') }), ...scheduleCityMeta(req, cityScope) });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/schedule/workers', async (req, res) => {
    try {
        res.json(await listScheduleWorkers(req.query.roleType));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/schedule/workers', async (req, res) => {
    try {
        const check = validateScheduleWorkerPayload(req.body || {});
        if (!check.valid) return res.status(400).json({ error: check.errors.join('; ') });
        const fullname = String(req.body?.fullname || '').trim();
        const roleType = normalizeRoleType(req.body?.roleType);

        const pool = await ensureScheduleTables();
        if (!pool) return res.status(500).json({ error: 'DB not connected' });
        await pool.query(
            `INSERT INTO schedule_workers (fullname, normalized_name, role_type, is_active)
             VALUES (?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE fullname = VALUES(fullname), role_type = VALUES(role_type), is_active = 1`,
            [fullname, normalizeWorkerName(fullname), roleType]
        );
        res.json({ success: true, workers: await listScheduleWorkers(roleType) });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.put('/schedule/day-status', async (req, res) => {
    try {
        const workerId = Number(req.body?.workerId);
        const date = String(req.body?.date || '').trim();
        const status = req.body?.status === 'working' ? 'working' : 'off';
        const startTime = status === 'working' ? String(req.body?.startTime || '').trim() : '';
        const endTime = status === 'working' ? String(req.body?.endTime || '').trim() : '';
        const zoneId = status === 'working' ? Number(req.body?.zoneId || 0) : 0;
        const zoneName = status === 'working' ? normalizeZone(req.body?.zoneName || '') : '';
        if (!Number.isInteger(workerId) || workerId <= 0 || !toDate(date)) {
            return res.status(400).json({ error: 'workerId и date обязательны' });
        }
        if (status === 'working' && (!startTime || !endTime || !zoneName)) {
            return res.status(400).json({ error: 'Для рабочего дня укажите время и локацию' });
        }

        const pool = await ensureScheduleTables();
        if (!pool) return res.status(500).json({ error: 'DB not connected' });
        if (status === 'working') {
            const allowedZones = await allowedZoneNames('all', pool, cityScopeForQuery(req.authUser));
            if (!new Set(allowedZones).has(zoneName)) return res.status(403).json({ error: 'Нет доступа к франшизе зоны' });
        }
        await pool.query(
            `INSERT INTO schedule_day_statuses (worker_id, work_date, status, start_time, end_time, zone_id, zone_name)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE status = VALUES(status), start_time = VALUES(start_time), end_time = VALUES(end_time), zone_id = VALUES(zone_id), zone_name = VALUES(zone_name)`,
            [workerId, date, status, startTime || null, endTime || null, zoneId || null, zoneName || null]
        );
        res.json({ success: true, status, startTime, endTime, zoneId: zoneId || null, zoneName });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/schedule/range', async (req, res) => {
    try {
        const start = toDate(req.query.start) || toDate(new Date().toISOString().slice(0, 10));
        const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 31);
        const roleType = normalizeRoleType(req.query.roleType);
        const dates = Array.from({ length: days }, (_, index) => formatIsoDate(addDays(start, index)));
        const dateSet = new Set(dates);
        const zonesStart = toDate(req.query.zonesStart) || start;
        const zonesDays = Math.min(Math.max(Number(req.query.zonesDays) || days, 1), 31);
        const zoneDates = Array.from({ length: zonesDays }, (_, index) => formatIsoDate(addDays(zonesStart, index)));
        const zoneDateSet = new Set(zoneDates);
        const csvDateSet = new Set([...dates, ...zoneDates]);
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        const pool = await ensureScheduleTables();
        const scheduleZones = await listScheduleZones(roleType, pool, cityScope);
        const allowedZones = scheduleZones.map((zone) => normalizeZone(zone.name));
        const allowedZoneSet = new Set(allowedZones);
        const allZoneNames = await allScheduleZoneNames(pool, cityScope);

        const csvPath = await resolveBookingsCsvPath(req.app);
        const bookings = await readBookings(csvPath, { allowedZones: allZoneNames, dates: csvDateSet });
        const rangeBookings = bookings
            .filter((booking) => dateSet.has(booking.date) && allowedZoneSet.has(booking.zoneFull))
            .map((booking) => ({
                fullname: booking.fullname,
                zone: booking.zone,
                zoneFull: booking.zoneFull,
                date: booking.date,
                startTime: booking.startTime,
                endTime: booking.endTime,
                timeRange: timeRange(booking),
                role: booking.role,
                status: booking.status || 'Запланирован'
            }));

        const performersMap = new Map();
        rangeBookings.forEach((booking) => {
            const key = `csv:${normalizeWorkerName(booking.fullname)}`;
            if (!performersMap.has(key)) {
                performersMap.set(key, {
                    id: key,
                    fullname: booking.fullname,
                    role: booking.role || roleLabel(roleType),
                    roleType,
                    days: emptyDays(dates),
                    dayStatuses: Object.fromEntries(dates.map((date) => [date, { status: 'off', label: 'Выходной' }])),
                    totalSlots: 0,
                    workingDays: 0,
                    source: 'csv'
                });
            }
            const performer = performersMap.get(key);
            performer.days[booking.date].push({ ...booking, workerId: performer.id });
            performer.dayStatuses[booking.date] = { status: 'slot', label: 'Слот проставлен' };
            performer.totalSlots += 1;
        });

        const performers = [...performersMap.values()]
            .map((performer) => {
                performer.workingDays = dates.filter((date) => performer.days[date].length > 0 || performer.dayStatuses[date]?.status === 'working').length;
                return performer;
            })
            .sort((a, b) => a.fullname.localeCompare(b.fullname, 'ru'));

        const bookedZonesByDate = new Map(zoneDates.map((date) => [date, new Set()]));
        bookings.forEach((booking) => {
            if (zoneDateSet.has(booking.date) && allowedZoneSet.has(booking.zoneFull)) {
                bookedZonesByDate.get(booking.date).add(booking.zoneFull);
            }
        });
        const zoneStats = zoneDates.map((date) => {
            const bookedZones = bookedZonesByDate.get(date) || new Set();
            return {
                date,
                busy: bookedZones.size,
                free: allowedZones.filter((zone) => !bookedZones.has(zone)).map(getShortZoneName),
                total: allowedZones.length
            };
        });

        res.json({
            ...scheduleCityMeta(req, cityScope),
            roleType,
            start: formatIsoDate(start),
            days,
            dates,
            performers,
            zones: scheduleZones,
            csvSource: req.app.locals.workshiftsSourceStatus || null,
            stats: {
                performers: performers.length,
                workers: 0,
                totalSlots: rangeBookings.length,
                workingToday: performers.filter((performer) => performer.days[dates[0]]?.length || performer.dayStatuses[dates[0]]?.status === 'working').length,
                withoutSlotToday: performers.filter((performer) => !performer.days[dates[0]]?.length).length,
                zones: zoneStats
            }
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/:date', async (req, res) => {
    try {
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        const pool = await ensureScheduleTables();
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const [allowedZones, allZoneNames] = await Promise.all([allowedZoneNames(roleType, pool, cityScope), allScheduleZoneNames(pool, cityScope)]);
        const allowedZoneSet = new Set(allowedZones);
        const csvPath = await resolveBookingsCsvPath(req.app);
        const bookings = await readBookings(csvPath, { allowedZones: allZoneNames, dates: [req.params.date] });
        const dateBookings = bookings.filter(b => b.date === req.params.date && allowedZoneSet.has(b.zoneFull));
        const result = dateBookings.map(b => ({
            fullname: b.fullname,
            zone: b.zone,
            zoneFull: b.zoneFull,
            date: b.date,
            startTime: b.startTime,
            endTime: b.endTime,
            timeRange: timeRange(b),
            role: b.role,
            status: b.status
        }));
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/free-zones/:date', async (req, res) => {
    try {
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        const pool = await ensureScheduleTables();
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const [allowedZones, allZoneNames] = await Promise.all([allowedZoneNames(roleType, pool, cityScope), allScheduleZoneNames(pool, cityScope)]);
        const csvPath = await resolveBookingsCsvPath(req.app);
        const bookings = await readBookings(csvPath, { allowedZones: allZoneNames, dates: [req.params.date] });

        const bookedZoneSet = new Set(bookings
            .filter(b => b.date === req.params.date)
            .map(b => b.zoneFull));

        const freeZones = [];
        for (let i = 0; i < allowedZones.length; i++) {
            const normalizedZone = normalizeZone(allowedZones[i]);
            if (!bookedZoneSet.has(normalizedZone)) {
                freeZones.push(getShortZoneName(allowedZones[i]));
            }
        }

        res.json(freeZones);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/schedule/zones', async (req, res) => {
    try {
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        res.json(await listScheduleZones(req.query.roleType, null, cityScope));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/schedule/zones', async (req, res) => {
    try {
        if (!requireAdmin(req, res)) return;
        const name = normalizeZone(req.body?.name || '');
        const roleType = normalizeRoleType(req.body?.roleType);
        const city = normalizeCityFilter(req.body?.city) || '76663cd1-710b-490f-aabc-997660fee3f7';
        if (!name) return res.status(400).json({ error: 'Название зоны обязательно' });
        if (!canAccessCity(req.authUser, city)) {
            recordBookingsCityScopeDenied(req, city);
            return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        }

        const pool = await ensureScheduleTables();
        if (!pool) return res.status(500).json({ error: 'DB not connected' });
        await pool.query(
            `INSERT INTO schedule_zones (name, normalized_name, role_type, city, is_active)
             VALUES (?, ?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE name = VALUES(name), role_type = VALUES(role_type), city = VALUES(city), is_active = 1`,
            [name, normalizeWorkerName(name), roleType, city]
        );
        res.json({ success: true, zones: await listScheduleZones(roleType, pool, cityScopeForQuery(req.authUser)) });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.delete('/schedule/zones/:id', async (req, res) => {
    try {
        if (!requireAdmin(req, res)) return;
        const zoneId = Number(req.params.id);
        if (!Number.isInteger(zoneId) || zoneId <= 0) return res.status(400).json({ error: 'id обязателен' });

        const pool = await ensureScheduleTables();
        if (!pool) return res.status(500).json({ error: 'DB not connected' });
        const [rows] = await pool.query('SELECT city FROM schedule_zones WHERE id = ? LIMIT 1', [zoneId]);
        const city = rows[0]?.city || '76663cd1-710b-490f-aabc-997660fee3f7';
        if (!canAccessCity(req.authUser, city)) {
            recordBookingsCityScopeDenied(req, city);
            return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        }
        await pool.query('UPDATE schedule_zones SET is_active = 0 WHERE id = ?', [zoneId]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/zones/all', async (req, res) => {
    try {
        const cityScope = cityScopeFromRequest(req);
        if (cityScope === null) return res.status(403).json({ error: 'Нет доступа к франшизе расписания' });
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const shortZones = (await listScheduleZones(roleType, null, cityScope)).map((zone) => zone.shortName);
        res.json(shortZones);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.ensureScheduleTables = ensureScheduleTables;
router.listScheduleZones = listScheduleZones;
router.allScheduleZoneNames = allScheduleZoneNames;
router.resolveBookingsCsvPath = resolveBookingsCsvPath;
router.publicLocationHelpers = { normalizeRoleType, normalizeWorkerName };
module.exports = router;

