const express = require('express');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const router = express.Router();
const { validateScheduleWorkerPayload } = require('../services/requestValidation');
const { readBookings } = require('../services/csvParser');
const { getPool } = require('../services/db');
const { canManageUsers } = require('../services/authService');
const { ZONES_BY_ROLE, getAllowedZonesByRole, getShortZoneName, normalizeZone } = require('../config/zones');

const WORKSHIFTS_PREFIX = 'workshifts_';
const WORKSHIFTS_EXTENSIONS = ['.csv', '.cvs'];
const REMOTE_CACHE_DIR = path.join(__dirname, '../uploads/remote_workshifts');

const DEFAULT_SCHEDULE_WORKERS = [
    'Пёрушкин Михаил Алексеевич',
    'Нестеренко Герман',
    'Енцов Е. П.',
    'Сокуренко Олег Алексеевич',
    'Еремин Александр Сергеевич',
    'Иванов Александр Олегович',
    'Николаенко Алексей Андреевич',
    'Колесниченко Лев',
    'Стариков Юрий',
    'Колпаков Игорь Валентинович',
    'Киселев Максим Евгеньевич',
    'Першиков Егор',
    'Мухлынин Сергей',
    'Хатыков Александр',
    'Чистов Cергей',
    'Ипполитова Елена',
    'Иванов Борис Александрович',
    'Третьяков Никита',
    'Гнучий Никита Романович',
    'Гнучий Александр Романович',
    'Зубарев Максим',
    'Битюкеев Дмитрий',
    'Соколов Константин Алексеевич',
    'Кривошеев Виктор',
    'Ершов Александр',
    'Варламов Всеволод Игоревич',
    'Юмик Марат Романович',
    'Машкоев Захар Андреевич',
    'Долинян Ваагн Суренович',
    'Костюковский Александр',
    'Эйвазов Сархан',
    'Спирин Артём',
    'Азизов Рафаэль Рашадат Олгы',
    'Флотский Р.Ю',
    'Воронов Евгений',
    'Фирак Игнат Сергеевич',
    'Кононов Олег',
    'Иванов Илья Олегович',
    'Уволен Никитин И.Н',
    'Уволен Нурлан .У. А',
    'Уволился Кабанов А.Г.',
    'Ермолаев А.А',
    'Масюков Даниил',
    'Панин Ярослав Дмитриевич',
    'Харитонов Александр Сергеевич',
    'Довлетова Лейла Адамовна'
];


function isWorkshiftsFile(name = '') {
    const lower = String(name || '').toLowerCase();
    return lower.startsWith(WORKSHIFTS_PREFIX) && WORKSHIFTS_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function getLocalCandidateDirs(app) {
    return [
        app.locals.workshiftsDir,
        process.env.WORKSHIFTS_DIR,
        process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Downloads') : null,
        'C:\\Users\\Администратор\\Downloads',
        'C:\\Users\\Administrator\\Downloads'
    ].filter(Boolean);
}

function findNewestLocalWorkshiftsFile(app) {
    const candidateDirs = getLocalCandidateDirs(app);
    let newest = null;

    for (const dir of candidateDirs) {
        if (!fs.existsSync(dir)) continue;
        for (const name of fs.readdirSync(dir)) {
            if (!isWorkshiftsFile(name)) continue;
            const fullPath = path.join(dir, name);
            const stat = fs.statSync(fullPath);
            if (!newest || stat.mtimeMs > newest.mtimeMs) newest = { fullPath, mtimeMs: stat.mtimeMs };
        }
    }

    return newest?.fullPath || '';
}

function getRemoteWorkshiftsUrl() {
    return process.env.WORKSHIFTS_REMOTE_URL || process.env.REMOTE_WORKSHIFTS_URL || process.env.WORKSHIFTS_REMOTE_BASE_URL || '';
}

function fetchRemote(url, { method = 'GET', timeoutMs = 8000 } = {}) {
    return new Promise((resolve, reject) => {
        const client = url.startsWith('https:') ? https : http;
        const req = client.request(url, { method, timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve({
                statusCode: res.statusCode || 0,
                headers: res.headers || {},
                body: Buffer.concat(chunks)
            }));
        });
        req.on('timeout', () => req.destroy(new Error(`Timeout loading ${url}`)));
        req.on('error', reject);
        req.end();
    });
}

function parseHrefCandidates(html) {
    return Array.from(String(html || '').matchAll(/href=["']?([^"'\s>]+)["']?/gi))
        .map((match) => decodeURIComponent(match[1].split('?')[0].split('#')[0]).split('/').pop())
        .filter(isWorkshiftsFile);
}

function inferRemoteTime(name, headers = {}) {
    const headerTime = Date.parse(headers['last-modified'] || '');
    if (Number.isFinite(headerTime)) return headerTime;

    const digits = String(name || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_.]?(\d{2})[-_.]?(\d{2})[-_.]?(\d{2}))?/);
    if (!digits) return 0;
    const [, year, month, day, hour = '00', minute = '00', second = '00'] = digits;
    const time = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
    return Number.isFinite(time) ? time : 0;
}

async function findNewestRemoteWorkshiftsFile(remoteUrl) {
    if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl)) return '';

    const base = remoteUrl.endsWith('/') ? remoteUrl : `${remoteUrl}/`;
    const directName = decodeURIComponent(new URL(remoteUrl).pathname.split('/').pop() || '');
    if (isWorkshiftsFile(directName)) return remoteUrl;

    const listing = await fetchRemote(base);
    if (listing.statusCode < 200 || listing.statusCode >= 300) {
        throw new Error(`Remote workshifts listing unavailable: HTTP ${listing.statusCode}`);
    }

    const names = Array.from(new Set(parseHrefCandidates(listing.body.toString('utf8'))));
    if (!names.length) return '';

    const candidates = [];
    for (const name of names) {
        const fileUrl = new URL(name, base).toString();
        let headers = {};
        try {
            const head = await fetchRemote(fileUrl, { method: 'HEAD', timeoutMs: 5000 });
            headers = head.headers || {};
        } catch (error) {
            headers = {};
        }
        candidates.push({ name, url: fileUrl, mtimeMs: inferRemoteTime(name, headers) });
    }

    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
    return candidates[0]?.url || '';
}

async function downloadRemoteWorkshiftsFile(fileUrl, app) {
    const response = await fetchRemote(fileUrl);
    if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new Error(`Remote workshifts file unavailable: HTTP ${response.statusCode}`);
    }

    fs.mkdirSync(REMOTE_CACHE_DIR, { recursive: true });
    const fileName = decodeURIComponent(new URL(fileUrl).pathname.split('/').pop() || `workshifts_remote_${Date.now()}.csv`);
    const safeName = isWorkshiftsFile(fileName) ? fileName : `workshifts_remote_${Date.now()}.csv`;
    const outputPath = path.join(REMOTE_CACHE_DIR, safeName);
    fs.writeFileSync(outputPath, response.body);
    app.locals.lastRemoteWorkshiftsPath = outputPath;
    app.locals.lastRemoteWorkshiftsUrl = fileUrl;
    return outputPath;
}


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

async function ensureScheduleZoneTable(pool) {
    await pool.query(`CREATE TABLE IF NOT EXISTS schedule_zones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        normalized_name VARCHAR(255) NOT NULL UNIQUE,
        role_type VARCHAR(32) NOT NULL DEFAULT 'engineer',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_schedule_zones_role_active (role_type, is_active),
        INDEX idx_schedule_zones_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);

    const zoneRows = Object.entries(ZONES_BY_ROLE).flatMap(([roleType, zones]) => zones.map((zone) => {
        const normalizedZone = normalizeZone(zone);
        return [normalizedZone, normalizeWorkerName(normalizedZone), roleType];
    }));
    if (zoneRows.length) {
        await pool.query(
            `INSERT IGNORE INTO schedule_zones (name, normalized_name, role_type, is_active)
             VALUES ${valuesPlaceholders(zoneRows, 3).replace(/\)/g, ', 1)')}`,
            flattenRows(zoneRows)
        );
    }
}

async function ensureScheduleTables() {
    const pool = await getPool();
    if (!pool) return null;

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

async function listScheduleZones(roleType = 'engineer', existingPool = null) {
    const normalizedRole = normalizeRoleType(roleType);
    const pool = existingPool || await ensureScheduleTables();
    if (!pool) {
        if (roleType === 'all') return ['courier', 'engineer'].flatMap((item) => defaultZones(item));
        return defaultZones(normalizedRole);
    }

    if (roleType === 'all') {
        const [rows] = await pool.query(
            `SELECT id, name, role_type, is_active
             FROM schedule_zones
             WHERE is_active = 1
             ORDER BY role_type ASC, name ASC`
        );
        return rows.map(rowToZone);
    }

    const [rows] = await pool.query(
        `SELECT id, name, role_type, is_active
         FROM schedule_zones
         WHERE role_type = ? AND is_active = 1
         ORDER BY name ASC`,
        [normalizedRole]
    );
    return rows.map(rowToZone);
}

async function allowedZoneNames(roleType = 'engineer', existingPool = null) {
    return (await listScheduleZones(roleType, existingPool)).map((zone) => normalizeZone(zone.name));
}

async function allScheduleZoneNames(existingPool = null) {
    const pool = existingPool || await ensureScheduleTables();
    if (!pool) return Array.from(new Set(['courier', 'engineer'].flatMap((roleType) => getAllowedZonesByRole(roleType).map(normalizeZone))));
    const [rows] = await pool.query(
        `SELECT name
         FROM schedule_zones
         WHERE is_active = 1`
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

async function resolveBookingsCsvPath(app) {
    const fallback = app.locals.csvPath || path.join(__dirname, '../data/bookings.csv');

    try {
        const localPath = findNewestLocalWorkshiftsFile(app);
        if (localPath) {
            app.locals.lastResolvedCsvPath = localPath;
            app.locals.lastResolvedCsvSource = 'local';
            return localPath;
        }

        const remoteUrl = getRemoteWorkshiftsUrl();
        if (remoteUrl) {
            const newestRemoteUrl = await findNewestRemoteWorkshiftsFile(remoteUrl);
            if (newestRemoteUrl) {
                const remotePath = await downloadRemoteWorkshiftsFile(newestRemoteUrl, app);
                app.locals.lastResolvedCsvPath = remotePath;
                app.locals.lastResolvedCsvSource = 'remote';
                return remotePath;
            }
        }
    } catch (e) {
        console.error('Ошибка поиска workshifts файла:', e.message);
    }

    if (app.locals.lastResolvedCsvPath && fs.existsSync(app.locals.lastResolvedCsvPath)) {
        return app.locals.lastResolvedCsvPath;
    }

    return fallback;
}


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
        const pool = await ensureScheduleTables();
        const [scheduleZones, workers] = await Promise.all([
            listScheduleZones(roleType, pool),
            listScheduleWorkers(roleType, pool)
        ]);
        const allowedZones = scheduleZones.map((zone) => normalizeZone(zone.name));
        const allowedZoneSet = new Set(allowedZones);
        const [statuses, allZoneNames] = await Promise.all([
            listScheduleStatuses(workers.map((worker) => worker.id), dates, pool),
            allScheduleZoneNames(pool)
        ]);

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
        workers.forEach((worker) => {
            performersMap.set(String(worker.id), {
                id: worker.id,
                fullname: worker.fullname,
                role: roleLabel(roleType),
                roleType: worker.roleType,
                days: emptyDays(dates),
                dayStatuses: Object.fromEntries(dates.map((date) => {
                    const dayStatus = statuses.get(`${worker.id}:${date}`) || { status: 'off', label: 'Выходной', startTime: '', endTime: '', timeRange: '', zoneId: null, zoneName: '' };
                    return [date, dayStatus];
                })),
                totalSlots: 0,
                workingDays: 0,
                source: worker.source
            });
        });

        const workerIndex = buildWorkerSearchIndex(workers);
        rangeBookings.forEach((booking) => {
            const worker = findWorkerForBooking(booking, workerIndex);
            const key = worker ? String(worker.id) : `csv:${normalizeWorkerName(booking.fullname)}`;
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
            roleType,
            start: formatIsoDate(start),
            days,
            dates,
            performers,
            zones: scheduleZones,
            stats: {
                performers: performers.length,
                workers: workers.length,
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
        const pool = await ensureScheduleTables();
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const [allowedZones, allZoneNames] = await Promise.all([allowedZoneNames(roleType, pool), allScheduleZoneNames(pool)]);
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
        const pool = await ensureScheduleTables();
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const [allowedZones, allZoneNames] = await Promise.all([allowedZoneNames(roleType, pool), allScheduleZoneNames(pool)]);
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
        res.json(await listScheduleZones(req.query.roleType));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/schedule/zones', async (req, res) => {
    try {
        if (!requireAdmin(req, res)) return;
        const name = normalizeZone(req.body?.name || '');
        const roleType = normalizeRoleType(req.body?.roleType);
        if (!name) return res.status(400).json({ error: 'Название зоны обязательно' });

        const pool = await ensureScheduleTables();
        if (!pool) return res.status(500).json({ error: 'DB not connected' });
        await pool.query(
            `INSERT INTO schedule_zones (name, normalized_name, role_type, is_active)
             VALUES (?, ?, ?, 1)
             ON DUPLICATE KEY UPDATE name = VALUES(name), role_type = VALUES(role_type), is_active = 1`,
            [name, normalizeWorkerName(name), roleType]
        );
        res.json({ success: true, zones: await listScheduleZones(roleType) });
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
        await pool.query('UPDATE schedule_zones SET is_active = 0 WHERE id = ?', [zoneId]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/zones/all', async (req, res) => {
    try {
        const roleType = req.query.roleType === 'engineer' ? 'engineer' : 'courier';
        const shortZones = (await listScheduleZones(roleType)).map((zone) => zone.shortName);
        res.json(shortZones);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
