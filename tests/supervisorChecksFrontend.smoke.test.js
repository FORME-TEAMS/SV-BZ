const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/supervisor-checks.html', 'utf8');
const js = fs.readFileSync('public/supervisor-checks.js', 'utf8');
const route = fs.readFileSync('routes/supervisorChecks.js', 'utf8');
const service = fs.readFileSync('services/supervisorCheckService.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const menu = fs.readFileSync('public/shared-menu.js', 'utf8');

assert.ok(html.includes('data-page="supervisor-checks"'));
assert.ok(html.includes('/supervisor-checks.js'));
assert.ok(js.includes('ФИО'));
assert.ok(js.includes('Время работы'));
assert.ok(js.includes('Начал слот'));
assert.ok(js.includes('Первая точка'));
assert.ok(js.includes('Бездействие на слоту'));
assert.ok(js.includes('Комментарий СВ'));
assert.ok(js.includes('Принятые меры'));
assert.ok(js.includes('/api/supervisor-checks/day'));
assert.ok(route.includes("router.get('/day'"));
assert.ok(route.includes("router.patch('/day/:date/rows/:rowId'"));
assert.ok(service.includes('ensureSupervisorCheckDay'));
assert.ok(service.includes('buildRowsFromSchedule'));
assert.ok(service.includes('bookingsRouter.listScheduleZones(roleType, pool, [])'));
assert.ok(service.includes('bookingsRouter.allScheduleZoneNames(pool, [])'));
assert.ok(!js.includes('checkCity'));
assert.ok(!route.includes('cityScopeFromRequest'));
assert.ok(js.includes('полигоны с сайта'));
assert.ok(server.includes("app.get('/supervisor-checks'"));
assert.ok(server.includes("millisecondsUntilNextDailyRun('12:00')"));
assert.ok(menu.includes('Проверка СВ'));

console.log('supervisorChecksFrontend.smoke.test.js passed');
