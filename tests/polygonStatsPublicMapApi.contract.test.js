process.env.DB_ENABLED = 'false';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');

const nrpPath = require.resolve('../services/nrpRepository');
require.cache[nrpPath] = {
  id: nrpPath,
  filename: nrpPath,
  loaded: true,
  exports: { listActiveRecords: async () => [{ displayNumber: '2002' }, { displayNumber: '2005' }, { displayNumber: '02009' }] }
};
const polygonStatsRouter = require('../routes/polygonStats');

function listen(app) { return new Promise((resolve) => { const server = app.listen(0, '127.0.0.1', () => resolve(server)); }); }
async function request(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-public-map-'));
  const polygonsDir = path.join(dir, 'polygons');
  const mskDir = path.join(dir, 'msk');
  const mskPolygonsDir = path.join(mskDir, 'polygons');
  fs.mkdirSync(polygonsDir, { recursive: true });
  fs.mkdirSync(mskPolygonsDir, { recursive: true });
  fs.writeFileSync(path.join(mskPolygonsDir, 'Корецкий.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  fs.writeFileSync(path.join(mskPolygonsDir, 'Катки.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37,55],[37,56],[38,56],[38,55],[37,55]]] }, properties: {} }));
  fs.writeFileSync(path.join(mskPolygonsDir, 'Узкий.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37.50,55.80],[37.50,55.90],[37.60,55.90],[37.60,55.80],[37.50,55.80]]] }, properties: {} }));
  fs.writeFileSync(path.join(polygonsDir, 'Общий.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[30,50],[30,51],[31,51],[31,50],[30,50]]] }, properties: {} }));
  fs.writeFileSync(path.join(dir, 'vendings (2).csv'), 'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections;FranchiseeName\n9999;Корневой файл не брать;8;8;ok;55.5;37.5;0;');
  fs.writeFileSync(path.join(mskDir, 'vendings.csv'), 'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections;FranchiseeName\n9998;Старый городской файл;8;0;ok;55.5;37.5;100;');
  fs.writeFileSync(path.join(mskDir, 'vendings (2).csv'), [
    'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections;FranchiseeName',
    '2001;Пустой;8;8;ok;55.5;37.5;0;',
    '2002;Полный в NRP;8;0;ok;55.6;37.6;100;',
    '2003;Давно не в сети;8;4;not_responding;55.7;37.7;50;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]"',
    '2004;Недавно не в сети;8;4;not_responding;55.8;37.8;50;"[{""disconnection_time"":""2999-06-01T10:00:00+03:00""}]"',
    '2005;Старый в NRP;8;4;not_responding;55.9;37.9;50;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]"',
    '2006;Офлайн полный;8;0;not_responding;55.55;37.55;100;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]"',
    'nas001;NAS полный;8;0;ok;55.56;37.56;100;',
    'nas_rus001;NAS RUS пустой;8;8;ok;55.57;37.57;0;',
    '2009.0;NRP номер с форматом;8;4;not_responding;55.58;37.58;50;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]";',
    '2010;НРП Коммерция полный;8;0;ok;55.59;37.59;100;;НРП Коммерция',
    '2011;Московский многопрофильный научно-клинический центр им. С. П. Боткина пустой;8;8;ok;55.51;37.51;0;',
    '2012;Семья Мерман полный;8;0;ok;55.52;37.52;100;',
    '2013;Обычная точка Синергия Сокол;8;8;ok;55.53;37.53;0;'
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'vobler.csv'), [
    'Широта,Долгота,Описание,Подпись',
    '55.872535705566406,37.538360595703125,"У Тоси Всё Вкусно! / 57к1, Бескудниковский бульвар",87984',
    '55.772605895996094,37.61089324951172,"Delicatessen / ул. Садовая-Каретная, д. 20, стр. 2",84921',
    '55.772705895996094,37.61099324951172,"Delicatessen дубль / ул. Садовая-Каретная, д. 20, стр. 2",84921',
    '55.70,37.70,Оставшаяся точка,77777'
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'sim.csv'), [
    'Широта,Долгота,Описание,Подпись',
    '55.71,37.71,СИМ точка 1,91001',
    '55.72,37.72,СИМ точка 2,91002',
    '55.73,37.73,СИМ дубль,91002'
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'battery.csv'), [
    'Широта,Долгота,Описание,Подпись',
    '55.74,37.74,АКБ точка 1,92001',
    '55.75,37.75,АКБ точка 2,92002'
  ].join('\n'));
  fs.writeFileSync(path.join(dir, 'polygon-map-layers.json'), JSON.stringify({ layers: [
    { id: 'battery', label: 'Замена АКБ', fileName: 'battery.csv', categoryPattern: 'АКБ|Батар', donePattern: 'замен|готов', color: '#ef4444' }
  ] }));
  const reportFormSubmissionsPath = path.join(dir, 'report_form_submissions.json');
  fs.writeFileSync(reportFormSubmissionsPath, JSON.stringify([{ id: 1, machineNumber: '87984', category: 'Воблеры', createdAt: '2026-07-02T00:00:00.000Z' }, { id: 2, machineNumber: '77777', category: 'NRP', createdAt: '2026-07-02T00:00:00.000Z' }, { id: 3, machineNumber: '84921', category: 'Воблер', createdAt: '2026-07-02T00:00:00.000Z' }]));
  const app = express();
  app.locals.polygonStatsDataDir = dir;
  app.locals.polygonStatsPolygonsDir = polygonsDir;
  app.locals.reportFormSubmissionsPath = reportFormSubmissionsPath;
  app.use('/api/polygon-stats', polygonStatsRouter);
  const server = await listen(app);
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let res = await request(baseUrl, '/api/polygon-stats/polygons');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.cities.includes('Москва'));
    assert.ok(res.data.cities.includes('Санкт-Петербург'));
    assert.ok(res.data.polygons.includes('Катки.geojson'));
    assert.ok(res.data.polygons.includes('Корецкий.geojson'));
    res = await request(baseUrl, '/api/polygon-stats/polygons?city=Москва');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.polygons.sort(), ['Катки.geojson', 'Корецкий.geojson', 'Узкий.geojson']);
    res = await request(baseUrl, '/api/polygon-stats/marker-layers');
    assert.strictEqual(res.status, 200);
    assert.ok(res.data.layers.some((layer) => layer.id === 'vobler' && layer.fileName === 'vobler.csv'));
    assert.ok(res.data.layers.some((layer) => layer.id === 'sim' && layer.fileName === 'sim.csv'));
    assert.ok(res.data.layers.some((layer) => layer.id === 'battery' && layer.fileName === 'battery.csv'));
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=vobler');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.mapInfo.state, 'vobler');
    assert.strictEqual(res.data.vendingsFile, 'vobler.csv');
    assert.strictEqual(res.data.selectedPolygon, '', 'marker layer must not depend on polygon files');
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['77777']);
    assert.strictEqual(res.data.mapInfo.sourceRows, 4);
    assert.strictEqual(res.data.mapInfo.uniqueMachineNumbers, 3);
    assert.strictEqual(res.data.mapInfo.duplicateNumberGroups, 1);
    assert.strictEqual(res.data.mapInfo.afterDuplicates, 3);
    assert.strictEqual(res.data.mapInfo.reportFormMatches, 2);
    assert.strictEqual(res.data.mapInfo.visibleVobler, 1);
    assert.strictEqual(res.data.mapInfo.removedByReportForm, 2);
    assert.strictEqual(res.data.mapInfo.removedDuplicates, 1);
    assert.strictEqual(res.data.mapInfo.outsidePolygon, 0);
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=vobler&polygon=Узкий.geojson&city=Москва');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.selectedPolygon, 'Узкий.geojson');
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['77777'], 'marker CSV rows must not be filtered by polygon files');
    assert.strictEqual(res.data.mapInfo.outsidePolygon, 0);
    const voblerAfterCleanup = fs.readFileSync(path.join(dir, 'vobler.csv'), 'utf8');
    assert.ok(!voblerAfterCleanup.includes('87984'));
    assert.ok(!voblerAfterCleanup.includes('84921'));
    assert.ok(!voblerAfterCleanup.includes('Delicatessen дубль'));
    assert.ok(voblerAfterCleanup.includes('77777'));
    assert.ok(voblerAfterCleanup.split('\n')[0].includes(','), 'vobler.csv must keep its comma delimiter after cleanup');
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=vobler&polygon=Корецкий.geojson');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['77777'], 'unlinked marker CSV rows must remain visible after the file is rewritten');
    assert.strictEqual(res.data.mapInfo.filteredByPriority, 0, 'marker layer must not be filtered by vending priority');
    assert.strictEqual(res.data.mapInfo.filteredByFranchise, 0, 'marker layer must not be filtered by vending franchise metadata');
    fs.writeFileSync(reportFormSubmissionsPath, JSON.stringify([
      { id: 1, machineNumber: '87984', category: 'Воблеры', createdAt: '2026-07-02T00:00:00.000Z' },
      { id: 2, machineNumber: '77777', category: 'Воблеры', createdAt: '2026-07-02T00:00:00.000Z' },
      { id: 3, machineNumber: '84921', category: 'Воблер', createdAt: '2026-07-02T00:00:00.000Z' }
    ]));
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=vobler');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.machines, []);
    assert.strictEqual(res.data.mapInfo.reportFormMatches, 1);
    assert.strictEqual(res.data.mapInfo.visibleVobler, 0);
    fs.writeFileSync(reportFormSubmissionsPath, JSON.stringify([
      { id: 10, machineNumber: '91001', category: 'Замена СИМ', online: 'Заменили', createdAt: '2026-07-02T00:00:00.000Z' },
      { id: 11, machineNumber: '91002', category: 'Замена СИМ', online: 'Не заменили', createdAt: '2026-07-02T00:00:00.000Z' }
    ]));
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=sim');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.vendingsFile, 'sim.csv');
    assert.strictEqual(res.data.mapInfo.state, 'sim');
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['91002']);
    assert.strictEqual(res.data.mapInfo.visibleSim, 1);
    assert.strictEqual(res.data.mapInfo.reportFormMatches, 1);
    assert.strictEqual(res.data.mapInfo.removedDuplicates, 1);
    const simAfterCleanup = fs.readFileSync(path.join(dir, 'sim.csv'), 'utf8');
    assert.ok(!simAfterCleanup.includes('91001'));
    assert.ok(simAfterCleanup.includes('91002'));
    fs.writeFileSync(reportFormSubmissionsPath, JSON.stringify([
      { id: 20, machineNumber: '92001', category: 'Замена АКБ', online: 'готово', createdAt: '2026-07-02T00:00:00.000Z' }
    ]));
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=battery');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.vendingsFile, 'battery.csv');
    assert.strictEqual(res.data.mapInfo.state, 'battery');
    assert.strictEqual(res.data.mapInfo.layerLabel, 'Замена АКБ');
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['92002']);
    assert.strictEqual(res.data.machines[0].stateLabel, 'Замена АКБ');
    assert.strictEqual(res.data.machines[0].color, '#ef4444');
    const batteryAfterCleanup = fs.readFileSync(path.join(dir, 'battery.csv'), 'utf8');
    assert.ok(!batteryAfterCleanup.includes('92001'));
    assert.ok(batteryAfterCleanup.includes('92002'));
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=problem');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.vendingsFile, 'vendings (2).csv');
    assert.strictEqual(res.data.selectedPolygon, 'Катки.geojson');
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber).sort(), ['2003', '2006']);
    assert.ok(!res.data.machines.some((item) => item.displayNumber === '9998'));
    assert.strictEqual(res.data.stats.total, 10);
    assert.strictEqual(res.data.stats.excluded.statsLocation, 3);
    assert.strictEqual(res.data.excludedNrpCount, 2);
    assert.strictEqual(res.data.stats.availabilityPercent, 66.67);
    assert.strictEqual(res.data.stats.notResponding, 3);
    assert.deepStrictEqual(res.data.mapInfo, { state: 'offline', visibleOfflineOver24h: 2, visibleOfflineOver24hWithoutNrp: 2, inNrp: 0, hiddenInNrp: 2, offlineOver24hInNrp: 2, offlineUnder24h: 1 });
    assert.strictEqual(res.data.cache.hit, false);
    assert.strictEqual(res.data.cache.ttlSeconds, 60);
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=problem');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.data.cache.hit, true);
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber).sort(), ['2003', '2006']);
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=full');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['2002']);
    assert.ok(!res.data.machines.some((item) => item.displayNumber === '2010'));
    assert.ok(!res.data.machines.some((item) => ['2011', '2012', '2013'].includes(item.displayNumber)));
    assert.strictEqual(res.data.cache.hit, false);
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=all&polygon=Корецкий.geojson&city=Москва');
    assert.strictEqual(res.status, 200);
    assert.ok(!res.data.machines.some((item) => item.displayNumber === '2010'));
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=empty&polygon=Корецкий.geojson&city=Москва');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber), ['2001']);
    assert.ok(!res.data.machines.some((item) => ['2011', '2013'].includes(item.displayNumber)));
    assert.strictEqual(res.data.city, 'Москва');
    assert.strictEqual(res.data.mapInfo.state, 'empty');
    res = await request(baseUrl, '/api/polygon-stats/public-map?state=offline');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data.machines.map((item) => item.displayNumber).sort(), ['2003', '2006']);
    assert.strictEqual(res.data.machines[0].isOfflineOver24h, true);
    res = await request(baseUrl, '/api/polygon-stats/public-map/diagnostics?state=problem');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(res.data, {
      city: 'Москва',
      vendingsFile: 'vendings (2).csv',
      selectedPolygon: 'Катки.geojson',
      hiddenNrp: 2,
      inNrp: 0,
      offlineUnder24h: 1,
      offlineOver24hWithoutNrp: 2,
      invalidCoords: 0,
      mapInfo: { state: 'offline', visibleOfflineOver24h: 2, visibleOfflineOver24hWithoutNrp: 2, inNrp: 0, hiddenInNrp: 2, offlineOver24hInNrp: 2, offlineUnder24h: 1 }
    });
  } finally { server.close(); }
  console.log('polygonStatsPublicMapApi.contract.test.js passed');
})().catch((error) => { console.error(error); process.exit(1); });
