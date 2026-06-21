const express = require('express');
const path = require('path');
const { readBookings } = require('../services/csvParser');
const { getPool } = require('../services/db');
const { normalizeZone } = require('../config/zones');
const bookingsRouter = require('./bookings');
const { canAccessCity } = require('../services/authService');
const { recordCityScopeDenied } = require('../services/observability');
const DEFAULT_PUBLIC_CITY = 'Москва';

const router = express.Router();
const DEFAULT_DAYS = 14;
const MAX_DAYS = 45;
const PUBLIC_BOOKING_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const PUBLIC_BOOKING_RATE_LIMIT_MAX = Number(process.env.PUBLIC_LOCATION_BOOKING_RATE_LIMIT_MAX || 20);
const publicBookingRateBuckets = new Map();

function locationBookingCityMeta(city = DEFAULT_PUBLIC_CITY) {
  return { cityScope: [city], cityScopeLabel: city, cityFilter: city };
}

function assertLocationBookingCityAccess(req, city = DEFAULT_PUBLIC_CITY) {
  if (canAccessCity(req.authUser, city)) return city;
  recordCityScopeDenied({
    module: 'location-bookings',
    route: req.route?.path || req.path || req.originalUrl || 'unknown',
    city,
    user: req.authUser?.login || req.authUser?.username || ''
  });
  const error = new Error('Нет доступа к выбранному городу');
  error.status = 403;
  throw error;
}

function normalizeDate(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

function todayIso() { return new Date().toISOString().slice(0, 10); }
function addDaysIso(dateIso, days) {
  const date = new Date(`${dateIso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function requestedDays(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(1, Math.floor(parsed)));
}
function roleType(value) { return value === 'engineer' ? 'engineer' : 'courier'; }
function cleanFullname(value) { return String(value || '').replace(/\s+/g, ' ').trim(); }
function normalizedZoneKey(value) { return normalizeZone(value).toLowerCase(); }
function publicLocationName(fullZone) {
  const normalized = normalizeZone(fullZone);
  const parts = normalized.split('_').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 3) return parts[parts.length - 1];
  return normalized
    .replace(/^(КУР|МУВ|ИНЖ)[_\s-]*/i, '')
    .replace(/^МСК[_\s-]*/i, '')
    .replace(/^[А-ЯЁA-Z][а-яёa-z]+[_\s-]+/u, '')
    .trim() || normalized;
}

function publicBookingRateLimitKey(req) {
  return String(req.headers['x-forwarded-for'] || req.ip || req.socket?.remoteAddress || 'unknown').split(',')[0].trim() || 'unknown';
}

function publicBookingRateLimit(req, res, next) {
  const now = Date.now();
  const key = publicBookingRateLimitKey(req);
  const current = publicBookingRateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    publicBookingRateBuckets.set(key, { count: 1, resetAt: now + PUBLIC_BOOKING_RATE_LIMIT_WINDOW_MS });
    return next();
  }
  current.count += 1;
  if (current.count > PUBLIC_BOOKING_RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ error: 'Слишком много попыток записи. Подождите несколько минут и попробуйте снова.' });
  }
  return next();
}

async function ensureLocationBookingTable(pool) {
  if (!pool) return null;
  await pool.query(`CREATE TABLE IF NOT EXISTS public_location_bookings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    booking_date DATE NOT NULL,
    zone_name VARCHAR(255) NOT NULL,
    normalized_zone_name VARCHAR(255) NOT NULL,
    location_name VARCHAR(255) NOT NULL,
    fullname VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_public_location_booking_day_zone (booking_date, normalized_zone_name),
    INDEX idx_public_location_bookings_date (booking_date),
    INDEX idx_public_location_bookings_name (fullname)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`);
  return pool;
}

function formatDbDate(value) {
  if (!value) return '';
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

async function listExistingPublicBookings(pool, dates = []) {
  if (!pool || !dates.length) return [];
  await ensureLocationBookingTable(pool);
  const [rows] = await pool.query(
    `SELECT id, DATE_FORMAT(booking_date, '%Y-%m-%d') AS booking_date, zone_name, normalized_zone_name, location_name, fullname, created_at
     FROM public_location_bookings
     WHERE booking_date IN (?)
     ORDER BY booking_date ASC, location_name ASC`,
    [dates]
  );
  return (rows || []).map((row) => ({ ...row, booking_date: formatDbDate(row.booking_date) }));
}

async function buildAvailability({ app, startDate = todayIso(), days = DEFAULT_DAYS, requestedRoleType = 'courier', pool = null } = {}) {
  const start = normalizeDate(startDate) || todayIso();
  const count = requestedDays(days);
  const dates = Array.from({ length: count }, (_, index) => addDaysIso(start, index));
  const role = roleType(requestedRoleType);
  const activePool = pool || await getPool();
  if (activePool) await ensureLocationBookingTable(activePool);
  const zones = await bookingsRouter.listScheduleZones(role, activePool, ['Москва']);
  const allZoneNames = await bookingsRouter.allScheduleZoneNames(activePool, ['Москва']);
  const csvPath = await bookingsRouter.resolveBookingsCsvPath(app || { locals: { csvPath: path.join(process.cwd(), 'data', 'bookings.csv') } });
  const csvBookings = await readBookings(csvPath, { allowedZones: allZoneNames, dates });
  const publicBookings = await listExistingPublicBookings(activePool, dates);

  const busyByDate = new Map(dates.map((date) => [date, new Set()]));
  csvBookings.forEach((booking) => {
    const set = busyByDate.get(booking.date);
    if (set) set.add(normalizedZoneKey(booking.zoneFull));
  });
  publicBookings.forEach((booking) => {
    const set = busyByDate.get(formatDbDate(booking.booking_date));
    if (set) set.add(normalizedZoneKey(booking.zone_name));
  });

  const daysResult = dates.map((date) => {
    const busy = busyByDate.get(date) || new Set();
    const locations = zones
      .filter((zone) => !busy.has(normalizedZoneKey(zone.name)))
      .map((zone) => ({ name: publicLocationName(zone.name), fullName: normalizeZone(zone.name), roleType: zone.roleType || role }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return { date, locations };
  });

  return { success: true, ...locationBookingCityMeta(), startDate: start, days: daysResult };
}

async function createPublicBooking({ app, fullname, date, zoneName, roleType: requestedRoleType = 'courier' } = {}) {
  const cleanName = cleanFullname(fullname);
  const bookingDate = normalizeDate(date);
  const normalizedZone = normalizeZone(zoneName);
  if (cleanName.length < 2) throw new Error('Укажите ФИО');
  if (!bookingDate) throw new Error('Выберите дату');
  if (!normalizedZone) throw new Error('Выберите локацию');
  const pool = await getPool();
  if (!pool) throw new Error('База данных недоступна, запись невозможна');
  await ensureLocationBookingTable(pool);
  const availability = await buildAvailability({ app, startDate: bookingDate, days: 1, requestedRoleType, pool });
  const available = availability.days[0]?.locations || [];
  const selected = available.find((location) => normalizedZoneKey(location.fullName) === normalizedZoneKey(normalizedZone));
  if (!selected) {
    const error = new Error('Локация уже занята на выбранный день');
    error.status = 409;
    throw error;
  }
  try {
    await pool.query(
      `INSERT INTO public_location_bookings (booking_date, zone_name, normalized_zone_name, location_name, fullname)
       VALUES (?, ?, ?, ?, ?)`,
      [bookingDate, selected.fullName, normalizedZoneKey(selected.fullName), selected.name, cleanName]
    );
  } catch (error) {
    if (error && (error.code === 'ER_DUP_ENTRY' || /duplicate/i.test(error.message))) {
      const duplicate = new Error('Локация уже занята на выбранный день');
      duplicate.status = 409;
      throw duplicate;
    }
    throw error;
  }
  return { success: true, ...locationBookingCityMeta(), booking: { date: bookingDate, fullname: cleanName, location: selected.name, zoneName: selected.fullName } };
}

router.get('/public/location-bookings/availability', async (req, res) => {
  try {
    assertLocationBookingCityAccess(req);
    res.json(await buildAvailability({ app: req.app, startDate: req.query.startDate, days: req.query.days, requestedRoleType: req.query.roleType }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router.post('/public/location-bookings', publicBookingRateLimit, async (req, res) => {
  try {
    assertLocationBookingCityAccess(req);
    res.status(201).json(await createPublicBooking({ app: req.app, fullname: req.body?.fullname, date: req.body?.date, zoneName: req.body?.zoneName, roleType: req.body?.roleType }));
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

router.get('/location-bookings', async (req, res) => {
  try {
    assertLocationBookingCityAccess(req);
    const start = normalizeDate(req.query.from) || todayIso();
    const days = requestedDays(req.query.days || 30);
    const dates = Array.from({ length: days }, (_, index) => addDaysIso(start, index));
    const pool = await getPool();
    if (!pool) return res.status(500).json({ error: 'DB not connected' });
    const rows = await listExistingPublicBookings(pool, dates);
    res.json({ success: true, ...locationBookingCityMeta(), bookings: rows.map((row) => ({ id: row.id, date: formatDbDate(row.booking_date), fullname: row.fullname, location: row.location_name, zoneName: row.zone_name, createdAt: row.created_at })) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

router._private = { buildAvailability, createPublicBooking, publicLocationName, ensureLocationBookingTable, matchedPublicBookings: listExistingPublicBookings, publicBookingRateLimit, assertLocationBookingCityAccess };
module.exports = router;
