const assert = require('assert');
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tasksMapRouter = require('../routes/tasksMap');

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function requestJson(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch (error) { data = { raw: text }; }
  return { status: response.status, data };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-map-'));
  try {
    const dataDir = path.join(tmp, 'data');
    const polygonsDir = path.join(dataDir, 'msk', 'polygons');
    const spbPolygonsDir = path.join(dataDir, 'spb', 'polygons');
    write(path.join(polygonsDir, 'Катки.geojson'), JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: 'Катки' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [37.0, 55.0], [38.0, 55.0], [38.0, 56.0], [37.0, 56.0], [37.0, 55.0]
          ]]
        }
      }]
    }));
    write(path.join(spbPolygonsDir, 'СВ _Милада.geojson'), JSON.stringify({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: 'СВ _Милада' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [30.0, 59.0], [31.0, 59.0], [31.0, 60.0], [30.0, 60.0], [30.0, 59.0]
          ]]
        }
      }]
    }));
    write(path.join(dataDir, 'spb', 'vendings (3).csv'), [
      'DisplayNumber;PlaceName;Address;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent',
      '42424;СПБ точка;СПБ адрес;8;4;ok;59.50;30.50;50',
    ].join('\n'));
    write(path.join(dataDir, 'vendings.csv'), [
      'DisplayNumber;PlaceName;Address;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent',
      '81908;Точка 1;Адрес 1;8;4;ok;55.50;37.50;50',
      '63232;Точка 2;Адрес 2;8;4;ok;55.60;37.60;50',
      '77777;Точка NRP;Адрес 3;8;4;ok;55.70;37.70;50',
      '88888;Точка 4;Адрес 4;8;4;ok;55.80;37.80;50',
      '55555;Нулевая задача;Адрес 6;8;4;ok;55.40;37.40;50',
      '66666;Старая задача;Адрес 7;8;4;ok;55.45;37.45;50',
      '99999;Вне полигона;Адрес 5;8;4;ok;59.00;40.00;50',
    ].join('\n'));
    write(path.join(dataDir, 'task.csv'), [
      'park_id\ttask_id\tstatus_name\ttask_type\tstation_id\tcharger_id\tcomment\tcontractor_id\tutc_created_dttm\tutc_processing_dttm\tutc_closed_dttm\tresolution',
      'park\tgreen-task\tcreated\tcharging_search\t81908\t<nil>\tЗеленая задача\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tyellow-task\tcreated\tnrp\t63232\t<nil>\tЖелтая задача\t<nil>\t2026-07-01 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tnrp-task\tcreated\tnrp\t77777\t<nil>\tПоказать NRP\t<nil>\t2026-06-29 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tred-task\tcreated\tnrp\t88888\t<nil>\tКрасная задача\t<nil>\t2026-06-29 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tmissing-task\tcreated\tnrp\t12345\t<nil>\tНет vending\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\toutside-task\tcreated\tnrp\t99999\t<nil>\tВне полигона\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tzero-task\tcreated\tnrp\t55555\t<nil>\tНулевая задача\t<nil>\t<nil>\t<nil>\t<nil>\t<nil>',
      'park\tneon-task\tcreated\tnrp\t66666\t<nil>\tСтарая задача\t<nil>\t2026-06-20 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\thidden-iot\tcreated\tiot_diagnostics\t81908\t<nil>\tСкрыть IOT\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\thidden-charger\tcreated\tdegraded_charger\t63232\t<nil>\tСкрыть charger\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\thidden-charge\tcreated\tdegraded_charge\t63232\t<nil>\tСкрыть charge\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\thidden-install\tcreated\tiot_installation\t77777\t<nil>\tСкрыть install\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tspb-task\tcreated\tdevice_diagnostics\t42424\t<nil>\tСПБ задача\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tclosed-task\tcreated\tnrp\t81908\t<nil>\tЗакрытая\t<nil>\t2026-07-02 09:00:00\t<nil>\t2026-07-02 10:00:00\tГотово',
      'park\tprocessing-task\tin_progress\tnrp\t81908\t<nil>\tНе показывать не created\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tduplicate-task\tcreated\tnrp\t81908\t<nil>\tСтарое состояние\t<nil>\t2026-07-02 08:00:00\t<nil>\t<nil>\t<nil>',
      'park\tduplicate-task\tcompleted\tnrp\t81908\t<nil>\tАктуальное состояние\t<nil>\t2026-07-02 08:00:00\t<nil>\t2026-07-02 11:00:00\tГотово',
    ].join('\n'));

    const app = express();
    app.locals.polygonStatsDataDir = dataDir;
    app.locals.polygonStatsPolygonsDir = path.join(dataDir, 'polygons');
    app.locals.tasksMapCsvPath = path.join(dataDir, 'task.csv');
    app.locals.tasksMapNow = new Date('2026-07-02T12:00:00Z');
    app.use('/api/tasks-map', tasksMapRouter);

    const server = await listen(app);
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`;
      const res = await requestJson(baseUrl, '/api/tasks-map/tasks?city=Москва&polygon=Катки.geojson');
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.success, true);
      assert.strictEqual(res.data.city, 'Москва');
      assert.strictEqual(res.data.selectedPolygon, 'Катки.geojson');
      assert.strictEqual(res.data.taskFile, 'task.csv');
      assert.strictEqual(res.data.vendingsFile, 'vendings.csv');
      assert.strictEqual(res.data.count, 6);
      assert.ok(res.data.taskTypes.some((item) => item.value === 'charging_search' && item.label === 'Поиск зарядки'));
      assert.strictEqual(res.data.stats.filteredTasks, 9);
      assert.strictEqual(res.data.stats.sourceRows, 17);
      assert.strictEqual(res.data.stats.createdRows, 15);
      assert.deepStrictEqual(res.data.tasks.map((item) => item.displayNumber).sort(), ['55555', '63232', '66666', '77777', '81908', '88888']);
      assert.deepStrictEqual(res.data.tasks.map((item) => item.color).sort(), ['green', 'green', 'red', 'red', 'red', 'yellow']);
      assert.strictEqual(res.data.stats.totalTasks, 9);
      assert.ok(!res.data.tasks.some((item) => ['iot_diagnostics', 'degraded_charger', 'degraded_charge', 'iot_installation'].includes(item.taskType)));
      assert.strictEqual(res.data.stats.visible, 6);
      assert.strictEqual(res.data.stats.missingVendings, 2);
      assert.strictEqual(res.data.stats.outsidePolygon, 1);
      assert.strictEqual(res.data.stats.green, 2);
      assert.strictEqual(res.data.stats.yellow, 1);
      assert.strictEqual(res.data.stats.red, 3);
      assert.ok(!res.data.tasks.some((item) => item.taskId === 'closed-task' || item.taskId === 'duplicate-task'));
      assert.strictEqual(res.data.tasks.find((item) => item.displayNumber === '55555').ageDays, 0);
      assert.strictEqual(res.data.tasks.find((item) => item.displayNumber === '55555').color, 'green');
      assert.strictEqual(res.data.tasks.find((item) => item.displayNumber === '66666').severity, 'neon_red');
      assert.strictEqual(res.data.tasks.find((item) => item.displayNumber === '63232').ageDays, 2);

      const filtered = await requestJson(baseUrl, '/api/tasks-map/tasks?city=Москва&polygon=Катки.geojson&taskType=charging_search');
      assert.strictEqual(filtered.status, 200);
      assert.strictEqual(filtered.data.taskType, 'charging_search');
      assert.strictEqual(filtered.data.count, 1);
      assert.strictEqual(filtered.data.stats.filteredTasks, 1);
      assert.deepStrictEqual(filtered.data.tasks.map((item) => item.displayNumber), ['81908']);

      const hidden = await requestJson(baseUrl, '/api/tasks-map/tasks?city=Москва&polygon=Катки.geojson&taskType=iot_diagnostics');
      assert.strictEqual(hidden.status, 200);
      assert.strictEqual(hidden.data.taskType, '');
      assert.strictEqual(hidden.data.count, 6);

      const spb = await requestJson(baseUrl, '/api/tasks-map/tasks?city=Санкт-Петербург&polygon=СВ%20_Милада.geojson');
      assert.strictEqual(spb.status, 200);
      assert.strictEqual(spb.data.city, 'Санкт-Петербург');
      assert.strictEqual(spb.data.selectedPolygon, 'СВ _Милада.geojson');
      assert.strictEqual(spb.data.vendingsFile, 'vendings (3).csv');
      assert.strictEqual(spb.data.count, 1);
      assert.deepStrictEqual(spb.data.tasks.map((item) => item.displayNumber), ['42424']);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().then(() => {
  console.log('tasksMapApi.contract.test.js passed');
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
