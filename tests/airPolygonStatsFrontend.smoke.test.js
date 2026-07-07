const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/air-polygon-stats.html', 'utf8');
const js = fs.readFileSync('public/air-polygon-stats.js', 'utf8');
const route = fs.readFileSync('routes/airPolygonStats.js', 'utf8');
const service = fs.readFileSync('services/airPolygonStatsService.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const routes = fs.readFileSync('routes/index.js', 'utf8');
const access = fs.readFileSync('config/accessRoutes.js', 'utf8');

assert.ok(html.includes('data-page="air-polygon-stats-public"'));
assert.ok(html.includes('Общее количество станций в полигоне'));
assert.ok(html.includes('Средний % заполненности'));
assert.ok(html.includes('% доступности (статус OK)'));
assert.ok(html.includes('Суммарное кол-во заполненных ячеек'));
assert.ok(html.includes('Суммарное кол-во пустых ячеек'));
assert.ok(html.includes('Среднее количество дней не в сети'));
assert.ok(js.includes('/api/air-polygon-stats/polygons'));
assert.ok(js.includes('/api/air-polygon-stats/summary?'));
assert.ok(route.includes("router.get('/summary'"));
assert.ok(route.includes("router.get('/polygons'"));
assert.ok(service.includes("path.join(dataDir, 'air')"));
assert.ok(service.includes('averageFillPercent'));
assert.ok(service.includes('averageOfflineDays'));
assert.ok(server.includes("app.get('/air-polygon-stats'"));
assert.ok(routes.includes("router.use('/api/air-polygon-stats'"));
assert.ok(access.includes("'/api/air-polygon-stats/summary'"));
assert.ok(access.includes("'/air-polygon-stats.js'"));

console.log('airPolygonStatsFrontend.smoke.test.js passed');
