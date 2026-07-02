const assert = require('assert');
const fs = require('fs');

const removedFiles = [
  'public/tasks.html',
  'public/location-booking.html',
  'public/location-booking.js',
  'public/location-booking-admin.html',
  'public/location-booking-admin.js',
  'public/availability-map.html',
  'public/availability-map.js',
  'public/daily-check.html',
  'public/daily-check.js',
  'routes/tasks.js',
  'routes/locationBookings.js',
  'routes/availabilityMap.js',
  'routes/dailyCheck.js',
  'services/availabilityMapService.js',
  'services/dailyCheckService.js',
  'public/consumables.html',
  'routes/consumables.js'
];
removedFiles.forEach((file) => assert.strictEqual(fs.existsSync(file), false, `${file} should be removed`));

const routesIndex = fs.readFileSync('routes/index.js', 'utf8');
const accessRoutes = fs.readFileSync('config/accessRoutes.js', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const sharedMenu = fs.readFileSync('public/shared-menu.js', 'utf8');
const sharedMobileMenu = fs.readFileSync('public/shared-mobile-menu.js', 'utf8');
const dashboard = fs.readFileSync('public/index-dashboard.js', 'utf8');

function includesLegacyPath(content, token) {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${escaped}(?=$|['\"\\s,])`).test(content);
}

const publicShells = [
  'public/shared-menu.js',
  'public/shared-mobile-menu.js',
  'public/index-dashboard.js',
  'public/salary.html',
  'public/nrp.html',
  'public/red-list.html',
  'public/compensations.html',
  'public/engineers.html'
].map((file) => fs.readFileSync(file, 'utf8')).join('\n');

[
  '/api/tasks',
  '/api/location-bookings',
  '/api/public/location-bookings',
  '/api/availability-map',
  '/api/daily-check',
  '/api/consumables'
].forEach((token) => {
  assert.ok(!includesLegacyPath(routesIndex, token), `${token} should not be mounted`);
  assert.ok(!includesLegacyPath(accessRoutes, token), `${token} should not be listed in access rules`);
});

[
  '/tasks',
  '/location-booking',
  '/location-booking-admin',
  '/availability-map',
  '/daily-check',
  '/consumables'
].forEach((token) => {
  assert.ok(!server.includes(`app.get('${token}',`) && !server.includes(`app.get("${token}",`), `${token} page route should not exist`);
  assert.ok(!includesLegacyPath(sharedMenu, token), `${token} should not be in desktop menu`);
  assert.ok(!includesLegacyPath(sharedMobileMenu, token), `${token} should not be in mobile menu`);
  assert.ok(!includesLegacyPath(dashboard, token), `${token} should not be in dashboard`);
  assert.ok(!publicShells.includes(`data-go="${token}"`) && !publicShells.includes(`data-nav-to="${token}"`) && !publicShells.includes(`'${token}'`), `${token} should not remain in visible shell navigation`);
});

['Задачи', 'Записи локаций', 'Карта SLA', 'Чекинг дня', 'Расходники'].forEach((label) => {
  assert.ok(!sharedMenu.includes(label), `${label} should not be in desktop menu`);
  assert.ok(!sharedMobileMenu.includes(label), `${label} should not be in mobile menu`);
  assert.ok(!dashboard.includes(label), `${label} should not be in dashboard`);
});

console.log('removedModulesAbsence.test.js passed');
