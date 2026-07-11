const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/schedule-generator.html', 'utf8');
const js = fs.readFileSync('public/schedule-generator.js', 'utf8');
const service = fs.readFileSync('services/scheduleGenerationService.js', 'utf8');
const route = fs.readFileSync('routes/scheduleGenerator.js', 'utf8');
const routes = fs.readFileSync('routes/index.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const menu = fs.readFileSync('public/shared-menu.js', 'utf8');

assert.ok(html.includes('data-page="schedule-generator"'));
assert.ok(html.includes('/schedule-generator.js'));
assert.ok(js.includes('Приоритетный полигон курьера'));
assert.ok(js.includes('Дни работы'));
assert.ok(js.includes('/api/schedule-generator/config?roleType=courier'));
assert.ok(js.includes('/api/schedule-generator/generate'));
assert.ok(service.includes('CENTRAL_POLYGONS'));
assert.ok(service.includes('Пушкинская'));
assert.ok(service.includes('Тверская'));
assert.ok(service.includes('Площадь Революции'));
assert.ok(service.includes('Белорусская'));
assert.ok(service.includes('Аэропорт'));
assert.ok(service.includes('Динамо'));
assert.ok(service.includes("source: worker.priorityPolygon ? 'central-priority-busy' : 'central-free'"));
assert.ok(service.includes("type: 'central-empty'"));
assert.ok(service.includes("type: 'no-free-polygon'"));
assert.ok(service.includes("listGeneratorPolygons(roleType = 'courier')"));
assert.ok(service.includes('bookingsRouter.listScheduleZones'));
assert.ok(route.includes("req.query.roleType === 'engineer' ? 'engineer' : 'courier'"));
assert.ok(route.includes("router.post('/workers'"));
assert.ok(route.includes("router.post('/generate'"));
assert.ok(routes.includes("/api/schedule-generator"));
assert.ok(server.includes("app.get('/schedule-generator'"));
assert.ok(menu.includes('Генератор графика'));

console.log('scheduleGeneratorFrontend.smoke.test.js passed');
