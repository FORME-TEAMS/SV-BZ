const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/street-workers.html', 'utf8');
const js = fs.readFileSync('public/street-workers.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const routes = fs.readFileSync('routes/index.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const desktopMenu = fs.readFileSync('public/shared-menu.js', 'utf8');
const mobileMenu = fs.readFileSync('public/shared-mobile-menu.js', 'utf8');
const migration = fs.readFileSync('migrations/014_street_worker_machines.sql', 'utf8');

assert.ok(html.includes('Уличники'));
assert.ok(html.includes('streetWorkersGrid'));
assert.ok(html.includes('streetWorkersExport'));
assert.ok(html.includes('/data/vendings*.csv'));
assert.ok(html.includes('/street-workers.js'));
assert.ok(js.includes('/api/street-workers/machines'));
assert.ok(js.includes('/api/me'));
assert.ok(js.includes('/api/settings/cities'));
assert.ok(js.includes("kind === 'online'"));
assert.ok(js.includes('Сохраняем аппарат в базе'));
assert.ok(js.includes('/machines/export.csv'));
assert.ok(js.includes('street-workers-remove'));
assert.ok(js.includes('offlineDurationLabel'));
assert.ok(js.includes('Не в сети:'));
assert.ok(js.includes("method: 'DELETE'"));
assert.ok(css.includes('.street-workers-card.is-online'));
assert.ok(css.includes('.street-workers-card.is-offline'));
assert.ok(css.includes('.street-workers-remove'));
assert.ok(css.includes('.street-workers-offline-duration'));
assert.ok(routes.includes("require('./streetWorkers')"));
assert.ok(routes.includes("'/api/street-workers'"));
assert.ok(server.includes("app.get('/street-workers'"));
assert.ok(desktopMenu.includes('Уличники'));
assert.ok(mobileMenu.includes("page: 'street-workers'"));
assert.ok(migration.includes('street_worker_machines'));

console.log('streetWorkersFrontend.smoke.test.js passed');
