process.env.DB_ENABLED = 'false';
process.env.PUBLIC_LOCATION_BOOKING_RATE_LIMIT_MAX = '2';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { getObservabilitySnapshot } = require('../services/observability');

const dbPath = require.resolve('../services/db');
const reservations = [];
const zones = [
  { id: 1, name: 'КУР_МСК_Корецкий_Белорусская', role_type: 'courier', city: 'Москва', is_active: 1 },
  { id: 2, name: 'КУР_МСК_Корецкий_Окружная', role_type: 'courier', city: 'Москва', is_active: 1 }
];
const queryLog = [];
const pool = {
  async query(sql, params = []) {
    queryLog.push(sql);
    if (/CREATE TABLE/i.test(sql)) return [[], []];
    if (/INSERT INTO public_location_bookings/i.test(sql)) {
      const [bookingDate, zoneName, normalizedZoneName, locationName, fullname] = params;
      if (reservations.some((row) => row.booking_date === bookingDate && row.normalized_zone_name === normalizedZoneName)) {
        const error = new Error('Duplicate entry');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      reservations.push({ id: reservations.length + 1, booking_date: bookingDate, zone_name: zoneName, normalized_zone_name: normalizedZoneName, location_name: locationName, fullname, created_at: '2026-06-08 12:00:00' });
      return [{ insertId: reservations.length }, []];
    }
    if (/FROM public_location_bookings/i.test(sql)) {
      const dates = Array.isArray(params[0]) ? params[0] : [];
      return [reservations.filter((row) => dates.includes(row.booking_date)), []];
    }
    if (/SELECT id, name, role_type, city, is_active\s+FROM schedule_zones/i.test(sql)) return [zones, []];
    if (/SELECT name\s+FROM schedule_zones/i.test(sql)) return [zones.map((zone) => ({ name: zone.name })), []];
    return [[], []];
  }
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: async () => pool } };

const router = require('../routes/locationBookings');

function listen(app) { return new Promise((resolve) => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); }); }
async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  assert.strictEqual(router._private.publicLocationName('КУР_МСК_Корецкий_Белорусская'), 'Белорусская');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'location-bookings-'));
  const csvPath = path.join(dir, 'bookings.csv');
  fs.writeFileSync(csvPath, '');
  const app = express();
  app.use(express.json());
  app.locals.csvPath = csvPath;
  app.use('/api', router);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/public/location-bookings/availability?startDate=2026-06-10&days=1');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.days[0].locations.map((item) => item.name), ['Белорусская', 'Окружная']);
    res = await request(baseUrl, '/api/public/location-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullname: 'Иван Иванов', date: '2026-06-10', zoneName: 'КУР_МСК_Корецкий_Белорусская' }) });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.data.booking.location, 'Белорусская');
    res = await request(baseUrl, '/api/public/location-bookings/availability?startDate=2026-06-10&days=1');
    assert.deepStrictEqual(res.data.days[0].locations.map((item) => item.name), ['Окружная']);
    res = await request(baseUrl, '/api/location-bookings?from=2026-06-10&days=1');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.bookings[0].fullname, 'Иван Иванов');

    for (let i = 0; i < 2; i += 1) {
      res = await request(baseUrl, '/api/public/location-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.77' }, body: JSON.stringify({}) });
      assert.strictEqual(res.status, 400);
    }
    res = await request(baseUrl, '/api/public/location-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.77' }, body: JSON.stringify({}) });
    assert.strictEqual(res.status, 429);
    assert.match(res.data.error, /Слишком много попыток/);

    const forbiddenApp = express();
    forbiddenApp.use(express.json());
    forbiddenApp.locals.csvPath = csvPath;
    forbiddenApp.use((req, _res, next) => {
      req.authUser = { login: 'location-spb-manager', role: 'manager', cityScope: ['Санкт-Петербург'] };
      next();
    });
    forbiddenApp.use('/api', router);
    const forbiddenServer = await listen(forbiddenApp);
    try {
      const forbiddenBaseUrl = `http://127.0.0.1:${forbiddenServer.address().port}`;
      const queriesBeforeForbidden = queryLog.length;

      res = await request(forbiddenBaseUrl, '/api/public/location-bookings/availability?startDate=2026-06-10&days=1');
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);

      res = await request(forbiddenBaseUrl, '/api/location-bookings?from=2026-06-10&days=1');
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);

      res = await request(forbiddenBaseUrl, '/api/public/location-bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.88' }, body: JSON.stringify({ fullname: 'Пётр Петров', date: '2026-06-10', zoneName: 'КУР_МСК_Корецкий_Окружная' }) });
      assert.strictEqual(res.status, 403);
      assert.match(res.data.error, /Нет доступа/);

      assert.strictEqual(queryLog.length, queriesBeforeForbidden);
    } finally {
      forbiddenServer.close();
    }

    const observability = getObservabilitySnapshot();
    assert.strictEqual(observability.cityScopeDeniedByTarget['location-bookings|/public/location-bookings/availability|Москва'], 1);
    assert.strictEqual(observability.cityScopeDeniedByTarget['location-bookings|/location-bookings|Москва'], 1);
    assert.strictEqual(observability.cityScopeDeniedByTarget['location-bookings|/public/location-bookings|Москва'], 1);
  } finally { server.close(); }
  console.log('locationBookingsApi.contract.test.js passed');
})().catch((error) => { console.error(error); process.exit(1); });
