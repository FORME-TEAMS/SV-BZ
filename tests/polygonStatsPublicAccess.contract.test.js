const assert = require('assert');
const path = require('path');

process.env.AUTH_SECRET = 'test-public-polygon-secret';
process.env.BASIC_AUTH_ENABLED = 'false';
process.env.PORT = '0';
process.env.DB_ENABLED = 'false';

const authServicePath = path.resolve(__dirname, '../services/authService.js');
const dbPath = path.resolve(__dirname, '../services/db.js');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const polygonStatsServicePath = path.resolve(__dirname, '../services/polygonStatsService.js');
const nrpRepositoryPath = path.resolve(__dirname, '../services/nrpRepository.js');

require.cache[authServicePath] = {
  id: authServicePath,
  filename: authServicePath,
  loaded: true,
  exports: {
    findActiveUser: async () => null,
    verifyCredentials: async () => null,
    seedAuthUsersFromConfig: async () => {},
    changeOwnPassword: async () => true,
    canManageUsers: () => false,
    canMutateData: () => false,
    canAccessModule: () => false,
    canExportCsv: () => false,
    canDeleteRecords: () => false,
  }
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { initDb: async () => false, hasConfig: () => false, getPool: async () => null, isDevFallbackEnabled: () => true } };
require.cache[auditServicePath] = { id: auditServicePath, filename: auditServicePath, loaded: true, exports: { logAudit: async () => true } };
require.cache[polygonStatsServicePath] = {
  id: polygonStatsServicePath,
  filename: polygonStatsServicePath,
  loaded: true,
  exports: {
    listPolygonFiles: () => ['Корецкий.geojson'],
    buildPolygonStats: () => ({
      vendingsFile: 'vendings (2).csv',
      selectedPolygon: 'Корецкий.geojson',
      machines: [
        { displayNumber: '2001', placeName: 'Пустой', address: '', status: 'ok', isEmpty: true, isFull: false, isOfflineOver24h: false, totalCells: 8, freeCells: 8, lat: 55.5, lon: 37.5 },
        { displayNumber: '2002', placeName: 'Уже в NRP', address: '', status: 'ok', isEmpty: false, isFull: true, isOfflineOver24h: false, totalCells: 8, freeCells: 0, lat: 55.6, lon: 37.6 },
        { displayNumber: '2003', placeName: 'Давно не в сети', address: '', status: 'not_responding', isEmpty: false, isFull: false, isOfflineOver24h: true, offlineHours: 30, totalCells: 8, freeCells: 4, lat: 55.7, lon: 37.7 }
      ],
      stats: { nrpInfo: { inDbNotResponding: 1, offlineOver24hInDb: 1, offlineUnder24h: 0 } }
    }),
    buildPolygonStatsHistoryViewAsync: async () => ({}),
    buildPolygonStatsMonthlyAverageViewAsync: async () => ({}),
    recordPolygonStatsMonthlyAverageAsync: async () => ({}),
    recordPolygonStatsSnapshotAsync: async () => ({}),
  }
};
require.cache[nrpRepositoryPath] = { id: nrpRepositoryPath, filename: nrpRepositoryPath, loaded: true, exports: { listActiveRecords: async () => [{ displayNumber: '2003' }] } };

const { app } = require('../server');

function listen(targetApp) {
  return new Promise((resolve) => {
    const server = targetApp.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (error) { data = { raw: text }; }
  return { status: response.status, text, data };
}

(async () => {
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/polygon-stats-map');
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes('Карта аппаратов по состоянию'));

    res = await request(baseUrl, '/api/polygon-stats/public-map?state=problem');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.vendingsFile, 'vendings (2).csv');
    assert.strictEqual(res.data.selectedPolygon, 'Корецкий.geojson');
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['2003']);
    assert.strictEqual(res.data.excludedNrpCount, 1);
    assert.strictEqual(res.data.mapInfo.visibleOfflineOver24h, 1);
    assert.strictEqual(res.data.mapInfo.visibleOfflineOver24hWithoutNrp, 0);
    assert.strictEqual(res.data.mapInfo.inNrp, 1);
    assert.strictEqual(res.data.mapInfo.hiddenInNrp, 0);
    assert.strictEqual(res.data.cache.hit, false);
    assert.strictEqual(res.data.cache.ttlSeconds, 60);
  } finally {
    server.close();
  }
})().then(() => {
  console.log('polygonStatsPublicAccess.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
