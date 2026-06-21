process.env.DB_ENABLED = 'false';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const auditLogs = [];
require.cache[auditServicePath] = {
  id: auditServicePath,
  filename: auditServicePath,
  loaded: true,
  exports: { logAudit: async (record) => { auditLogs.push(record); return true; } }
};
const nrpRepository = require('../services/nrpRepository');
const polygonStatsRouter = require('../routes/polygonStats');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function request(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}
async function textRequest(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  return { status: response.status, text: await response.text(), headers: response.headers };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-api-'));
  const polygonsDir = path.join(dir, 'polygons');
  const mskDir = path.join(dir, 'msk');
  const mskPolygonsDir = path.join(mskDir, 'polygons');
  fs.mkdirSync(polygonsDir, { recursive: true });
  fs.mkdirSync(mskPolygonsDir, { recursive: true });
  fs.writeFileSync(path.join(mskPolygonsDir, 'zone.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  const sharedVendings = [
    'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Hidden;Disconnections',
    '2001;Точка;8;4;ok;55.5;37.5;100;false;',
    '2002;Скрытая точка;8;4;ok;55.5;37.5;50;true;',
    '2003;Не в NRP Москвы;8;4;not_responding;55.5;37.5;50;false;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]"',
    '3001;СПБ точка;10;5;ok;59.5;30.5;0;false;'
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'vendings.csv'), sharedVendings);
  fs.writeFileSync(path.join(mskDir, 'vendings.csv'), sharedVendings);
  const spbDir = path.join(dir, 'spb');
  const spbPolygonsDir = path.join(spbDir, 'polygons');
  fs.mkdirSync(spbPolygonsDir, { recursive: true });
  fs.writeFileSync(path.join(spbPolygonsDir, 'spb-zone.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[30,59],[30,60],[31,60],[31,59],[30,59]]] }, properties: {} }));
  fs.writeFileSync(path.join(spbDir, 'vendings.csv'), 'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent\n3001;СПБ точка;10;5;ok;59.5;30.5;0\n');
  nrpRepository.listActiveRecords = async () => [{ displayNumber: '2003', city: 'Санкт-Петербург' }];
  const app = express();
  app.locals.polygonStatsDataDir = dir;
  app.locals.polygonStatsPolygonsDir = polygonsDir;
  app.locals.polygonStatsHistoryPath = path.join(dir, 'polygon-stats-history.json');
  app.locals.polygonStatsMonthlyAveragesPath = path.join(dir, 'polygon-stats-monthly-averages.json');
  app.use((req, _res, next) => { req.authUser = { role: 'admin', cityScope: [] }; next(); });
  app.use('/api/polygon-stats', polygonStatsRouter);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/polygon-stats/polygons');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.polygons.includes('zone.geojson'));
    assert.ok(res.data.polygons.includes('spb-zone.geojson'));
    assert.strictEqual(res.data.allCities, true);
    res = await request(baseUrl, '/api/polygon-stats/summary');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.cityLabel, 'Все доступные города');
    assert.strictEqual(res.data.stats.total, 6);
    res = await request(baseUrl, '/api/polygon-stats/summary?city=Санкт-Петербург&polygon=spb-zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.city, 'Санкт-Петербург');
    assert.strictEqual(res.data.stats.emptyPercent, 100);
    res = await request(baseUrl, '/api/polygon-stats/summary?city=Москва&polygon=zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.stats.total, 2);
    assert.strictEqual(res.data.stats.notResponding, 1);
    assert.strictEqual(res.data.stats.availabilityPercent, 50);
    assert.strictEqual(res.data.stats.excluded.notResponding, 0);
    assert.strictEqual(res.data.stats.notRespondingSources.over24WithoutNrp, 1);
    assert.strictEqual(res.data.stats.nrpPolygonScope.activeOnSite, 0);
    assert.strictEqual(res.data.stats.nrpPolygonScope.matchedSelectedPolygon, 0);
    assert.strictEqual(res.data.stats.fullPercent, 50);
    const excludedCsv = await textRequest(baseUrl, '/api/polygon-stats/excluded-machines/export.csv?city=Москва&polygon=zone.geojson');
    assert.strictEqual(excludedCsv.status, 200);
    assert.match(excludedCsv.headers.get('content-type') || '', /text\/csv/);
    assert.ok(excludedCsv.text.includes('excluded_reason;nrpInDb;offlineDurationHours;availabilityImpact;publicMapVisibility;DisplayNumber;PlaceName'));
    assert.ok(excludedCsv.text.includes('2002;Скрытая точка'));
    assert.ok(excludedCsv.text.includes('Hidden=true'));
    assert.ok(!excludedCsv.text.includes('not_responding;2003;Не в NRP Москвы'));
    assert.ok(auditLogs.some((log) => log.entityType === 'polygon_stats'
      && log.action === 'export_excluded_machines_csv'
      && log.after.cityScopeLabel === 'Москва'
      && log.after.cityFilter === 'Москва'
      && log.after.exportedCities.includes('Москва')));
    const allExcludedCsv = await textRequest(baseUrl, '/api/polygon-stats/excluded-machines/export.csv');
    assert.strictEqual(allExcludedCsv.status, 200);
    assert.ok(allExcludedCsv.text.includes('2002;Скрытая точка'));
    assert.ok(!allExcludedCsv.text.includes('Файл vendings*.csv не найден'));
    assert.ok(auditLogs.some((log) => log.entityType === 'polygon_stats'
      && log.action === 'export_excluded_machines_csv'
      && log.after.cityFilter === ''
      && log.after.cityScope.includes('Москва')
      && log.after.exportedCities.includes('Москва')
      && log.after.exportedCities.includes('Санкт-Петербург')));
    const hiddenCsv = await textRequest(baseUrl, '/api/polygon-stats/hidden-machines/export.csv?city=Москва&polygon=zone.geojson');
    assert.strictEqual(hiddenCsv.status, 200);
    assert.ok(auditLogs.some((log) => log.entityType === 'polygon_stats'
      && log.action === 'export_hidden_machines_csv'
      && log.after.cityScopeLabel === 'Москва'
      && log.after.cityFilter === 'Москва'
      && log.after.exportedCities.includes('Москва')));
    assert.strictEqual(res.data.machines, undefined);
    res = await request(baseUrl, '/api/polygon-stats/machines?polygon=zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.machines.length, 2);
    assert.ok(res.data.machines.every((machine) => machine.visibilityReason));
    assert.ok(res.data.machines.find((item) => item.displayNumber === '2003'));
    res = await request(baseUrl, '/api/polygon-stats/history?polygon=zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.history, []);
    res = await request(baseUrl, '/api/polygon-stats/snapshot', { method: 'POST' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.success, true);
    res = await request(baseUrl, '/api/polygon-stats/history?polygon=zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.history.length, 1);
    res = await request(baseUrl, '/api/polygon-stats/monthly-average?polygon=zone.geojson');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.average, null);
    res = await request(baseUrl, '/api/polygon-stats/monthly-average', { method: 'POST' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.success, true);
  } finally {
    server.close();
  }
  console.log('polygonStatsApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
