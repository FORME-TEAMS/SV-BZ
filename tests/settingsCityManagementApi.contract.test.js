const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-city-management-'));
process.env.AUTH_SECRET = 'test-settings-city-management-secret';
process.env.BASIC_AUTH_ENABLED = 'false';
process.env.PORT = '0';
process.env.CITY_DIRECTORY_PATH = path.join(tempDir, 'cities.json');

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');
const salarySettingsPath = path.resolve(__dirname, '../services/salarySettings.js');

const users = {
  admin: { id: 1, login: 'admin', role: 'admin', isActive: true, sessionVersion: 1, permissions: { slots: true, csvExport: true, deleteRecords: true } },
};

require.cache[authServicePath] = { id: authServicePath, filename: authServicePath, loaded: true, exports: {
  findActiveUser: async (login) => users[login] || null,
  verifyCredentials: async () => users.admin,
  seedAuthUsersFromConfig: async () => {}, changeOwnPassword: async () => true,
  listUsers: async () => [users.admin], createUser: async () => ({}), updateUser: async () => ({}),
  canManageUsers: (u) => u?.role === 'admin', canMutateData: () => true, canAccessModule: () => true, canExportCsv: () => false, canDeleteRecords: () => false,
  ROLES: ['admin', 'manager', 'viewer'], PERMISSIONS: ['slots'], ROLE_PERMISSIONS: { admin: { slots: true } },
}};
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async () => true, listAuditLogs: async () => [] } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false } };
require.cache[salarySettingsPath] = { id: salarySettingsPath, filename: salarySettingsPath, loaded: true, exports: { getSalarySettings: async () => ({}), updateSalarySettings: async () => ({}), DEFAULT_SALARY_SETTINGS: {} } };

const { app, signAuth } = require('../server');
const { recordCityScopeDenied } = require('../services/observability');
app.locals.polygonStatsDataDir = tempDir;
app.locals.polygonStatsPolygonsDir = path.join(tempDir, 'polygons');
fs.mkdirSync(app.locals.polygonStatsPolygonsDir, { recursive: true });

const listen = (a) => new Promise((resolve) => { const server = a.listen(0, '127.0.0.1', () => resolve(server)); });
const cookieFor = (user) => `app_auth=${encodeURIComponent(signAuth(user))}`;
async function jsonRequest(base, route, options = {}) {
  const response = await fetch(`${base}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

(async () => {
  const server = await listen(app);
  const base = `http://127.0.0.1:${server.address().port}`;
  const authHeaders = { Cookie: cookieFor(users.admin) };
  try {
    let result = await jsonRequest(base, '/api/settings/cities', {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Казань', key: 'kazan', aliases: ['kzn'] })
    });
    assert.strictEqual(result.response.status, 201);
    assert.strictEqual(result.data.city.name, 'Казань');
    assert.strictEqual(result.data.city.folderCode, 'kazan');
    assert.ok(result.data.city.polygonsDir.endsWith(path.join('kazan', 'polygons')));
    assert.ok(fs.existsSync(path.join(tempDir, 'kazan', 'polygons')));
    assert.ok(result.data.cities.some((city) => city.name === 'Казань' && city.polygonsDir.endsWith(path.join('kazan', 'polygons'))));

    recordCityScopeDenied({ module: 'polygon-stats', route: '/summary', city: 'Казань', user: 'settings-contract' });
    recordCityScopeDenied({ module: 'heatmap', route: '/files', city: 'Казань', user: 'settings-contract' });
    result = await jsonRequest(base, '/api/settings/cities/kazan/diagnostics', { headers: authHeaders });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.city.name, 'Казань');
    assert.ok(result.data.paths.dataDir.endsWith('kazan'));
    assert.strictEqual(result.data.files.dataDirExists, true);
    assert.strictEqual(result.data.files.polygonsDirExists, true);
    assert.ok(Array.isArray(result.data.warnings));
    assert.strictEqual(result.data.observability.cityScopeDenied.byModule['polygon-stats'], 1);
    assert.strictEqual(result.data.observability.cityScopeDenied.byModule.heatmap, 1);
    assert.ok(result.data.observability.cityScopeDenied.byTarget['polygon-stats|/summary|Казань']);

    fs.writeFileSync(path.join(tempDir, 'vendings.csv'), [
      'DisplayNumber,PlaceName,Address,Status,LocationLatitude,LocationLongitude,CellsTotal,FreeCellsCount',
      '1001,Точка,Адрес,ok,55.75,37.61,10,0'
    ].join('\n'));
    result = await jsonRequest(base, '/api/settings/vendings/diagnostics', { headers: authHeaders });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.source.found, true);
    assert.strictEqual(result.data.index.sourceFile, 'vendings.csv');
    assert.strictEqual(result.data.index.rows, 1);

    result = await jsonRequest(base, '/api/settings/vendings/rebuild-index', { method: 'POST', headers: authHeaders });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.success, true);
    assert.strictEqual(result.data.index.sourceFile, 'vendings.csv');
    assert.strictEqual(result.data.index.rows, 1);

    result = await jsonRequest(base, '/api/settings/cities/kazan', {
      method: 'PUT',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: 'Europe/Samara', aliases: ['kzn', 'kazan-city'], modules: { polygonStats: true } })
    });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.city.timezone, 'Europe/Samara');
    assert.strictEqual(result.data.city.modules.polygonStats, true);
    assert.ok(result.data.city.aliases.includes('kazan-city'));

    result = await jsonRequest(base, '/api/settings/cities/kazan/status', {
      method: 'PATCH',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: false })
    });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.city.isActive, false);

    result = await jsonRequest(base, '/api/settings/cities', {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Казань', key: 'kazan2' })
    });
    assert.strictEqual(result.response.status, 400);

    const geojson = JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[49, 55], [49, 56], [50, 56], [50, 55], [49, 55]]] }, properties: {} });
    let form = new FormData();
    form.append('geojsonFile', new Blob([geojson], { type: 'application/geo+json' }), 'kazan-zone.geojson');
    result = await jsonRequest(base, '/api/settings/polygon-cities/preview', { method: 'POST', headers: authHeaders, body: form });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.preview.valid, true);
    assert.deepStrictEqual(result.data.preview.bbox, [49, 55, 50, 56]);
    assert.strictEqual(result.data.preview.featureCount, 1);
    assert.strictEqual(result.data.preview.pointCount, 5);
    assert.match(result.data.preview.hash, /^[a-f0-9]{64}$/);

    form = new FormData();
    form.append('city', 'Казань');
    form.append('name', 'kazan-zone.geojson');
    form.append('geojsonFile', new Blob([geojson], { type: 'application/geo+json' }), 'kazan-zone.geojson');
    result = await jsonRequest(base, '/api/settings/polygon-cities/upload', { method: 'POST', headers: authHeaders, body: form });
    assert.strictEqual(result.response.status, 201);
    assert.strictEqual(result.data.result.city, 'Казань');
    assert.strictEqual(result.data.result.polygon, 'kazan-zone.geojson');
    assert.strictEqual(result.data.result.featureCount, 1);
    assert.match(result.data.result.hash, /^[a-f0-9]{64}$/);
    assert.ok(fs.existsSync(path.join(tempDir, 'kazan', 'polygons', 'kazan-zone.geojson')));

    const overwriteGeojson = JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[49.1, 55.1], [49.1, 55.9], [49.9, 55.9], [49.9, 55.1], [49.1, 55.1]]] }, properties: {} });
    form = new FormData();
    form.append('city', 'Казань');
    form.append('name', 'kazan-zone.geojson');
    form.append('geojsonFile', new Blob([overwriteGeojson], { type: 'application/geo+json' }), 'kazan-zone.geojson');
    result = await jsonRequest(base, '/api/settings/polygon-cities/upload', { method: 'POST', headers: authHeaders, body: form });
    assert.strictEqual(result.response.status, 201);
    assert.ok(result.data.result.archivePath && fs.existsSync(result.data.result.archivePath));
    const archivePath = result.data.result.archivePath;

    result = await jsonRequest(base, '/api/settings/polygon-cities/rollback', {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ city: 'Казань', name: 'kazan-zone.geojson', archivePath })
    });
    assert.strictEqual(result.response.status, 200);
    assert.strictEqual(result.data.result.polygon, 'kazan-zone.geojson');
    assert.ok(fs.readFileSync(path.join(tempDir, 'kazan', 'polygons', 'kazan-zone.geojson'), 'utf8').includes('49'));
  } finally {
    server.close();
  }
})().then(() => console.log('settingsCityManagementApi.contract.test.js passed')).catch((error) => { console.error(error); process.exit(1); });
