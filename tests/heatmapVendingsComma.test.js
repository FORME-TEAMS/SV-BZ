const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { buildOperationsHeatmap } = require('../services/heatmapService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heatmap-vendings-comma-'));
fs.writeFileSync(path.join(dir, 'operations_export_2026_05_16T23_55_47.csv'), 'дата;фио;c;d;e;f;ID вендинга;x;y;z;Название региона\n2026-05-16 10:00;Иванов;;;;;92394;;; ;Москва\n');
fs.writeFileSync(path.join(dir, 'vendings.csv'), 'ID,ParkID,DisplayNumber,VendingType,CellsTotal,FreeCellsCount,SerialNumber,IMEI,Status,Firmware,HasWiFi,WiFiEnabled,HasDisplay,UseSwallowButton,MNO,ICCID,RAT,Volume,PlacementStatus,LocationID,LocationLatitude,LocationLongitude,City\n1,p,92394,relink,6,1,s,,ok,f,false,true,false,false,,,,,u,loc,55.7729,37.6100,Москва\n');

const data = buildOperationsHeatmap('', { dataDir: dir });
assert.strictEqual(data.totalOperations, 2);
assert.strictEqual(data.totalAvailablePoints, 1);
assert.strictEqual(data.points.length, 1);
assert.strictEqual(data.points[0].displayNumber, '92394');
console.log('heatmapVendingsComma.test.js passed');
