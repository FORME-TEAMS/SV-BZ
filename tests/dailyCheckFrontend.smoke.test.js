const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/daily-check.html', 'utf8');
const js = fs.readFileSync('public/daily-check.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const routes = fs.readFileSync('routes/index.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const migration = fs.readFileSync('migrations/010_daily_check_machines.sql', 'utf8');
const menu = fs.readFileSync('public/shared-menu.js', 'utf8');

assert.ok(html.includes('dailyCheckPolygons'));
assert.ok(html.includes('vendings_map_export_ru*.csv'));
assert.ok(html.includes('самый свежий файл по началу названия'));
assert.ok(html.includes('operations_export_*.csv'));
assert.ok(html.includes('dailyCheckTableBody'));
assert.ok(js.includes('/api/daily-check/config'));
assert.ok(js.includes('/api/daily-check/collect'));
assert.ok(js.includes('daily-check-'));
assert.ok(css.includes('.daily-check-wrap'));
assert.ok(routes.includes("require('./dailyCheck')"));
assert.ok(routes.includes("/api/daily-check"));
assert.ok(server.includes('scheduleDailyCheckCollection'));
assert.ok(server.includes('millisecondsUntilNextDailyCheckRun'));
assert.ok(server.includes("app.get('/daily-check'"));
assert.ok(server.includes('captureDailyCheckForApp'));
assert.ok(migration.includes('daily_check_machines'));
assert.ok(menu.includes('Чекинг дня'));
console.log('dailyCheckFrontend.smoke.test.js passed');
