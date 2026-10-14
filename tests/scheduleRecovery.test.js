const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { buildCsv } = require('../services/csvService');
const { readBookings } = require('../services/csvParser');
const M = '76663cd1-710b-490f-aabc-997660fee3f7', S = '77058ee0-dccc-4341-96bd-0d2f13951df4';
const A = '3aa113db-f4af-44d2-94e1-714de13e2d9d';
const date = '2026-10-12', zone = 'МУВ_МСК Корецкий САО';
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(__dirname, '.schedule-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('schedule accepts named columns in CSV/TSV and legacy positional workshifts', async (t) => {
  const dir = temporary(t), file = path.join(dir, 'workshifts.csv');
  for (const delimiter of [';', ',', '\t']) {
    fs.writeFileSync(file, buildCsv(['zone', 'start_time', 'fullname', 'work_date', 'end_time', 'status', 'role'],
      [[zone, '09:00', 'Иван Иванов', date, '18:00', 'Запланирован', 'Мувер']], { delimiter }));
    const rows = await readBookings(file, { allowedZones: [zone], dates: [date] });
    assert.equal(rows.length, 1, 'delimiter ' + JSON.stringify(delimiter));
    assert.equal(rows[0].fullname, 'Иван Иванов');
    assert.equal(rows[0].startTime, '09:00');
  }
  const legacy = Array(14).fill(''); legacy[2] = 'Пётр Петров'; legacy[3] = 'Запланирован'; legacy[5] = zone;
  legacy[10] = date; legacy[11] = '10:00'; legacy[13] = '19:00';
  fs.writeFileSync(file, legacy.join('\t'));
  assert.equal((await readBookings(file, { allowedZones: [zone], dates: [date] }))[0].fullname, 'Пётр Петров');
  fs.writeFileSync(file, buildCsv(['ФИО', 'Зона', 'Дата смены', 'Время начала', 'Время окончания', 'Статус'],
    [['Анна', zone, '12.10.2026', '09:00', '18:00', 'Запланирован'],
     ['Удалён', zone, '12.10.2026', '09:00', '18:00', 'Отменён'],
     ['Чужой', 'Другая зона', '12.10.2026', '09:00', '18:00', 'Запланирован']], { delimiter: ';' }));
  const rows = await readBookings(file, { allowedZones: [zone], dates: [date] });
  assert.deepEqual(rows.map(row => row.fullname), ['Анна']);
});
test('UUID schedule scope reads unmigrated city zones without exposing another franchise', async (t) => {
  const dir = temporary(t);
  const zones = [
    { id: 1, name: zone, city: 'Москва', role_type: 'engineer', is_active: 1 },
    { id: 2, name: 'СПБ зона', city: 'Санкт-Петербург', role_type: 'engineer', is_active: 1 },
    { id: 3, name: 'EMP зона', city: A, role_type: 'engineer', is_active: 1 }
  ];
  const data = zones.map((item, i) => {
    const values = Array(14).fill('');
    values[2] = 'Работник ' + (i + 1); values[3] = 'Запланирован'; values[5] = item.name;
    values[10] = date; values[11] = '09:00'; values[13] = '18:00'; return values.join('\t');
  }).join('\n');
  fs.writeFileSync(path.join(dir, 'workshifts_2026_10_15.csv'), data);
  const pool = { query: async (sql, params = []) => {
    if (sql.includes('SHOW COLUMNS')) return [[...['city', 'start_time', 'end_time', 'zone_id', 'zone_name'].map(Field => ({ Field }))]];
    if (/SELECT/.test(sql) && /FROM schedule_zones/.test(sql)) {
      let rows = zones;
      if (sql.includes('city IN')) rows = rows.filter(row => params.includes(row.city));
      if (sql.includes('role_type = ?')) rows = rows.filter(row => row.role_type === params.at(-1));
      return [rows];
    }
    return [[]];
  } };
  const dbPath = require.resolve('../services/db'), routePath = require.resolve('../routes/bookings');
  const previous = new Map([dbPath, routePath].map(file => [file, require.cache[file]]));
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { getPool: async () => pool } };
  delete require.cache[routePath];
  const app = express(); app.locals.workshiftsDirs = [dir]; app.locals.csvPath = path.join(dir, 'workshifts_2026_10_15.csv');
  app.use((req, _res, next) => { req.authUser = { role: 'manager', cityScope: [M] }; next(); });
  app.use('/api/bookings', require('../routes/bookings'));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const [file, original] of previous) { if (original) require.cache[file] = original; else delete require.cache[file]; }
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const city of ['', M, 'Москва']) {
    const response = await fetch(base + '/api/bookings/schedule/range?' + new URLSearchParams({ start: date, days: '7', roleType: 'engineer', city }));
    assert.equal(response.status, 200);
    const schedule = await response.json();
    assert.equal(schedule.stats.totalSlots, 1);
    assert.equal(schedule.performers[0].fullname, 'Работник 1');
    assert.equal(schedule.zones[0].city, M);
  }
  assert.equal((await fetch(base + '/api/bookings/schedule/range?city=' + S)).status, 403);
});

test('schedule page normalizes old franchise URL and renders slots on desktop and mobile', async () => {
  const vm = require('vm');
  class Element {
    constructor() { this.value = ''; this.dataset = {}; this.innerHTML = ''; this.textContent = ''; this.classList = { add() {}, remove() {} }; }
    querySelectorAll() { return []; }
    addEventListener() {}
  }
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  get('scheduleRole').value = 'engineer'; get('scheduleStart').value = date;
  get('scheduleCity').dataset.initialCity = 'Москва';
  const slot = { zone, zoneFull: zone, timeRange: '09:00–18:00', status: 'Запланирован' };
  const payload = {
    roleType: 'engineer', dates: [date], zones: [{ name: zone, city: M }],
    performers: [{ id: 'csv:ivan', fullname: 'Иван Иванов', roleType: 'engineer', days: { [date]: [slot] }, dayStatuses: {}, totalSlots: 1, workingDays: 1 }],
    stats: { performers: 1, totalSlots: 1, workingToday: 1, withoutSlotToday: 0, zones: [] }
  };
  const calls = [];
  const context = {
    URLSearchParams, console, setTimeout, clearTimeout,
    window: {
      location: { search: '?city=Москва', pathname: '/schedule' }, history: { replaceState() {} },
      Franchisees: { id: value => value === 'Москва' ? M : value, label: value => value === M ? 'Бери Заряд МСК!' : value }
    },
    document: { getElementById: get, querySelector: selector => get(selector), querySelectorAll: () => [] },
    apiClient: { json: async url => { calls.push(url); return url === '/api/me' ? { user: { role: 'manager', cityScope: ['Москва'] } } : payload; } },
    UiFeedback: { showApiError: error => { throw error; } }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/schedule-utils.js'), 'utf8'), context);
  const source = fs.readFileSync(path.join(__dirname, '../public/schedule.js'), 'utf8');
  vm.runInContext(source.slice(0, source.lastIndexOf('\nrenderShell();')), context);
  await context.loadScheduleCities();
  assert.equal(get('scheduleCity').value, M);
  await context.loadSchedule();
  const query = new URL(calls.find(url => url.includes('/schedule/range?')), 'http://local').searchParams;
  assert.equal(query.get('city'), M);
  assert.match(get('scheduleTable').innerHTML, /Иван Иванов/);
  assert.match(get('scheduleTable').innerHTML, /Корецкий/);
  assert.match(get('scheduleMobileList').innerHTML, /Иван Иванов/);
  assert.match(get('scheduleMobileList').innerHTML, /09:00/);
  assert.equal(get('scheduleSkeleton').hidden, true);
});
