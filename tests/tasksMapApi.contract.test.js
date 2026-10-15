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
    write(path.join(dataDir, 'vending.csv'), [
      'id;display_number;franchisee_id;location_name;cells_total;FreeCellsCount;status;latitude;longitude;DustinessPercent',
      'cb0e1fc0-b05c-4c29-b1c1-626246619f47;81908;76663cd1-710b-490f-aabc-997660fee3f7;Точка 1;8;4;ok;55.5;37.5;50',
      ';63232;76663cd1-710b-490f-aabc-997660fee3f7;Точка 2;8;4;ok;55.6;37.6;50',
      ';77777;76663cd1-710b-490f-aabc-997660fee3f7;NRP;8;4;ok;55.7;37.7;50',
      ';88888;76663cd1-710b-490f-aabc-997660fee3f7;Точка 4;8;4;ok;55.8;37.8;50',
      ';99999;76663cd1-710b-490f-aabc-997660fee3f7;Снаружи;8;4;ok;59;40;50',
      ';42424;77058ee0-dccc-4341-96bd-0d2f13951df4;СПБ;8;4;ok;59.5;30.5;50',
    ].join('\n'));
    write(path.join(dataDir, 'task.csv'), [
      'park_id\ttask_id\tstatus_name\ttask_type\tstation_id\tcharger_id\tcomment\tcontractor_id\tutc_created_dttm\tutc_processing_dttm\tutc_closed_dttm\tresolution',
      'park\tgreen-task\tcreated\tcharging_search\tcb0e1fc0-b05c-4c29-b1c1-626246619f47\t<nil>\tЗеленая задача\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tyellow-task\tcreated\tnrp\t63232\t<nil>\tЖелтая задача\t<nil>\t2026-07-01 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tnrp-task\tcreated\tnrp\t77777\t<nil>\tПоказать NRP\t<nil>\t2026-06-29 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tred-task\tcreated\tnrp\t88888\t<nil>\tКрасная задача\t<nil>\t2026-06-29 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tmissing-task\tcreated\tnrp\t12345\t<nil>\tНет vending\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\toutside-task\tcreated\tnrp\t99999\t<nil>\tВне полигона\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tspb-task\tcreated\tdevice_diagnostics\t42424\t<nil>\tСПБ задача\t<nil>\t2026-07-02 09:00:00\t<nil>\t<nil>\t<nil>',
      'park\tclosed-task\tcreated\tnrp\t81908\t<nil>\tЗакрытая\t<nil>\t2026-07-02 09:00:00\t<nil>\t2026-07-02 10:00:00\tГотово',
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
      assert.strictEqual(res.data.city, '76663cd1-710b-490f-aabc-997660fee3f7');
      assert.strictEqual(res.data.selectedPolygon, 'Катки.geojson');
      assert.strictEqual(res.data.taskFile, 'task.csv');
      assert.strictEqual(res.data.vendingsFile, 'vending.csv');
      assert.strictEqual(res.data.count, 4);
      assert.ok(res.data.taskTypes.some((item) => item.value === 'charging_search' && item.label === 'Поиск зарядки'));
      assert.strictEqual(res.data.stats.filteredTasks, 7);
      assert.deepStrictEqual(res.data.tasks.map((item) => item.displayNumber).sort(), ['63232', '77777', '81908', '88888']);
      assert.deepStrictEqual(res.data.tasks.map((item) => item.color).sort(), ['green', 'red', 'red', 'yellow']);
      assert.strictEqual(res.data.stats.totalTasks, 7);
      assert.strictEqual(res.data.stats.visible, 4);
      assert.strictEqual(res.data.stats.missingVendings, 2);
      assert.strictEqual(res.data.stats.outsidePolygon, 1);
      assert.strictEqual(res.data.stats.green, 1);
      assert.strictEqual(res.data.stats.yellow, 1);
      assert.strictEqual(res.data.stats.red, 2);
      assert.strictEqual(res.data.tasks.find((item) => item.displayNumber === '63232').ageDays, 2);

      const filtered = await requestJson(baseUrl, '/api/tasks-map/tasks?city=Москва&polygon=Катки.geojson&taskType=charging_search');
      assert.strictEqual(filtered.status, 200);
      assert.strictEqual(filtered.data.taskType, 'charging_search');
      assert.strictEqual(filtered.data.count, 1);
      assert.strictEqual(filtered.data.stats.filteredTasks, 1);
      assert.deepStrictEqual(filtered.data.tasks.map((item) => item.displayNumber), ['81908']);

      const spb = await requestJson(baseUrl, '/api/tasks-map/tasks?city=Санкт-Петербург&polygon=СВ%20_Милада.geojson');
      assert.strictEqual(spb.status, 200);
      assert.strictEqual(spb.data.city, '77058ee0-dccc-4341-96bd-0d2f13951df4');
      assert.strictEqual(spb.data.selectedPolygon, 'СВ _Милада.geojson');
      assert.strictEqual(spb.data.vendingsFile, 'vending.csv');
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
