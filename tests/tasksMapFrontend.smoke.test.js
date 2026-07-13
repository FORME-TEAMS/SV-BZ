const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/tasks-map.html', 'utf8');
const js = fs.readFileSync('public/tasks-map.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const routes = fs.readFileSync('routes/index.js', 'utf8');
const access = fs.readFileSync('config/accessRoutes.js', 'utf8');

assert.ok(html.includes('id="tasksMapCity"'), 'city selector should exist');
assert.ok(html.includes('id="tasksMapPolygon"'), 'polygon selector should exist');
assert.ok(html.includes('id="tasksMapType"'), 'task type selector should exist');
assert.ok(html.includes('charging_search') && html.includes('Поиск зарядки'), 'charging_search filter should exist');
assert.ok(html.includes('device_diagnostics') && html.includes('Диагностика аппарата'), 'device_diagnostics filter should exist');
assert.ok(html.includes('wrapping_and_branding') && html.includes('Оклейка и брейдинг'), 'wrapping_and_branding filter should exist');
assert.ok(html.includes('modular_repair') && html.includes('Модульный ремонт'), 'modular_repair filter should exist');
assert.ok(html.includes('charging_diagnostics') && html.includes('Диагностика зарядки'), 'charging_diagnostics filter should exist');
assert.ok(html.includes('data/task.csv') && html.includes('data/task.cvs'), 'task source should be documented');
assert.ok(html.includes('is-task-green') && html.includes('is-task-yellow') && html.includes('is-task-red'), 'legend should include task age colors');
assert.ok(js.includes('/api/polygon-stats/polygons?city='), 'frontend should load city polygon filters');
assert.ok(js.includes('/api/tasks-map/tasks?'), 'frontend should request tasks endpoint');
assert.ok(js.includes("params.set('taskType', taskType)"), 'frontend should pass task type filter');
const routeSource = fs.readFileSync('routes/tasksMap.js', 'utf8');
assert.ok(!routeSource.includes('hiddenNrp'), 'backend should not hide tasks by NRP');
assert.ok(fs.readFileSync('services/tasksPolygonStats.js', 'utf8').includes('buildTasksPolygonStats'), 'task polygon stats service should exist');
assert.ok(routeSource.includes('resolveCityDataDir'), 'backend should resolve city-specific vendings directories');
assert.ok(routeSource.includes('vendingsByStation(req, city)'), 'backend should pick vendings for the selected city');
assert.ok(routeSource.includes('HIDDEN_TASK_TYPES'), 'backend should define hidden task types for the tasks map');
assert.ok(routeSource.includes('iot_diagnostics') && routeSource.includes('degraded_charger') && routeSource.includes('iot_installation'), 'backend should hide iot diagnostics, degraded charger and iot installation tasks');
assert.ok(js.includes('new ymaps.Placemark'), 'frontend should render Yandex map markers');
assert.ok(js.includes('function fitTaskBounds') && js.includes('map.setCenter(bounds[0], 13') && js.includes('map.setZoom(10'), 'map should not zoom out too far when filters leave few points');
assert.ok(css.includes('.tasks-map-legend .is-task-green') && css.includes('.tasks-map-legend .is-task-yellow') && css.includes('.tasks-map-legend .is-task-red'), 'task legend colors should be styled');
assert.ok(server.includes("app.get('/tasks-map'"), 'server should expose tasks map page');
assert.ok(routes.includes("router.use('/api/tasks-map'"), 'router should mount tasks map API');
assert.ok(access.includes("'/api/tasks-map/tasks'") && access.includes("'/tasks-map/tasks'"), 'tasks map API should be public');

console.log('tasksMapFrontend.smoke.test.js passed');
