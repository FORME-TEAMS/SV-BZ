const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildTasksPolygonStats, taskCsvPath } = require('../services/tasksPolygonStats');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-polygon-stats-'));
const msk = path.join(dir, 'msk');
const polygons = path.join(msk, 'polygons');
fs.mkdirSync(polygons, { recursive: true });
fs.writeFileSync(path.join(polygons, 'СВ зона.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37.5,55.6],[37.5,55.9],[37.9,55.9],[37.9,55.6],[37.5,55.6]]] }, properties: {} }));
fs.writeFileSync(path.join(polygons, 'Юг.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[38,55],[38,55.3],[38.3,55.3],[38.3,55],[38,55]]] }, properties: {} }));
fs.writeFileSync(path.join(polygons, 'СВ дубль.geojson'), JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[37.55,55.65],[37.55,55.85],[37.85,55.85],[37.85,55.65],[37.55,55.65]]] }, properties: {} }));
fs.writeFileSync(path.join(dir, 'vending.csv'), [
  'display_number;location_name;cells_total;FreeCellsCount;status;latitude;longitude;DustinessPercent;franchisee_id;id',
  '1001.0;СВ 1;8;4;ok;55.70;37.60;50;76663cd1-710b-490f-aabc-997660fee3f7;00000000-0000-4000-8000-000000000001',
  '1002;СВ 2;8;4;ok;55.80;37.70;50;76663cd1-710b-490f-aabc-997660fee3f7;00000000-0000-4000-8000-000000000002',
  '2001;Юг;8;4;ok;55.10;38.10;50;76663cd1-710b-490f-aabc-997660fee3f7;00000000-0000-4000-8000-000000000003',
].join('\n'));
fs.writeFileSync(path.join(dir, 'task.csv'), [
  'park_id\ttask_id\tstatus_name\ttask_type\tstation_id\tcharger_id\tcomment\tcontractor_id\tutc_created_dttm\tutc_processing_dttm\tutc_closed_dttm\tresolution',
  'park\tt1\tcreated\tnrp\t00000000-0000-4000-8000-000000000001\t<nil>\t1 day\t<nil>\t2026-07-08 12:00:00\t<nil>\t<nil>\t<nil>',
  'park\tt2\tcreated\tnrp\t00000000-0000-4000-8000-000000000002\t<nil>\t3 day\t<nil>\t2026-07-06 12:00:00\t<nil>\t<nil>\t<nil>',
  'park\tt3\tcreated\tnrp\t00000000-0000-4000-8000-000000000003\t<nil>\tsouth\t<nil>\t2026-07-07 12:00:00\t<nil>\t<nil>\t<nil>',
  'park\tclosed\tcreated\tnrp\t00000000-0000-4000-8000-000000000001\t<nil>\tdone\t<nil>\t2026-07-06 12:00:00\t<nil>\t2026-07-07 12:00:00\tготово'
].join('\n'));

assert.strictEqual(taskCsvPath(msk), path.join(dir, 'task.csv'));
const result = buildTasksPolygonStats({ dataDir: msk, polygonsDir: polygons, city: 'Москва', now: new Date('2026-07-09T12:00:00Z') });
assert.strictEqual(result.byPolygon['СВ зона.geojson'].openTasks, 2);
assert.strictEqual(result.byPolygon['СВ зона.geojson'].averageAgeDays, 2);
assert.strictEqual(result.byPolygon['Юг.geojson'].openTasks, 1);
assert.strictEqual(result.byPolygon['СВ дубль.geojson'].openTasks, 2);
assert.strictEqual(result.totals.openTasks, 3);
assert.strictEqual(result.totals.averageAgeDays, 2);
console.log('tasksPolygonStats.test.js passed');
