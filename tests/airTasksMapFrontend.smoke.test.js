const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/air-tasks-map.html', 'utf8');
const js = fs.readFileSync('public/air-tasks-map.js', 'utf8');
const routeSource = fs.readFileSync('routes/airTasksMap.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const routes = fs.readFileSync('routes/index.js', 'utf8');
const access = fs.readFileSync('config/accessRoutes.js', 'utf8');
const originalTasksHtml = fs.readFileSync('public/tasks-map.html', 'utf8');
const originalTasksJs = fs.readFileSync('public/tasks-map.js', 'utf8');

assert.ok(html.includes('data-page="air-tasks-map-public"'));
assert.ok(html.includes('data/air'), 'AIR page should document AIR polygons folder');
assert.ok(html.includes('/air-tasks-map.js'));
assert.ok(js.includes('/api/air-tasks-map/polygons'), 'AIR frontend should load AIR polygon endpoint');
assert.ok(js.includes('/api/air-tasks-map/tasks?'), 'AIR frontend should load AIR task endpoint');
assert.ok(routeSource.includes("path.join(tasksMapDataDir(req), 'air')"), 'AIR backend should read polygons from data/air');
assert.ok(routeSource.includes("router.get('/polygons'"), 'AIR backend should expose polygon list');
assert.ok(routeSource.includes("if (!createdAt) return { ageDays: 1, color: 'green'"), 'AIR backend should not emit red 0-day tasks');
assert.ok(server.includes("app.get('/air-tasks-map'"));
assert.ok(routes.includes("router.use('/api/air-tasks-map'"));
assert.ok(access.includes("'/api/air-tasks-map/tasks'") && access.includes("'/api/air-tasks-map/polygons'"));
assert.ok(access.includes("'/air-tasks-map'") && access.includes("'/air-tasks-map.js'"));
assert.ok(!originalTasksHtml.includes('data/air'), 'existing tasks-map page must remain unchanged');
assert.ok(!originalTasksJs.includes('/api/air-tasks-map/'), 'existing tasks-map JS must remain unchanged');

console.log('airTasksMapFrontend.smoke.test.js passed');
