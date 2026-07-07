const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { buildPolygonStats, buildHiddenMachinesExport, buildExcludedMachinesExport, buildPolygonStatsHistoryView, buildPolygonStatsMonthlyAverageView, buildPolygonStatsSnapshot, parseVendingsForPolygonStats, applyNrpNotRespondingScope, recordPolygonStatsMonthlyAverage, recordPolygonStatsSnapshot, resolveCityDataDir, resolveCityPolygonsDir, resolveVendingsDataDir } = require('../services/polygonStatsService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-'));
const polygonsDir = path.join(dir, 'polygons');
const mskDir = path.join(dir, 'msk');
const mskPolygonsDir = path.join(mskDir, 'polygons');
const spbDir = path.join(dir, 'spb');
const spbPolygonsDir = path.join(spbDir, 'polygons');
fs.mkdirSync(polygonsDir, { recursive: true });
fs.mkdirSync(mskPolygonsDir, { recursive: true });
fs.mkdirSync(spbPolygonsDir, { recursive: true });
const centerGeoJson = JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[37.60, 55.70], [37.60, 55.80], [37.70, 55.80], [37.70, 55.70], [37.60, 55.70]]] } }]
});
fs.writeFileSync(path.join(polygonsDir, 'center.geojson'), centerGeoJson);
fs.writeFileSync(path.join(mskPolygonsDir, 'center.geojson'), centerGeoJson);
fs.writeFileSync(path.join(mskPolygonsDir, 'center-swapped.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[55.70, 37.60], [55.80, 37.60], [55.80, 37.70], [55.70, 37.70], [55.70, 37.60]]] } }]
}));
fs.writeFileSync(path.join(spbPolygonsDir, 'spb.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[30.20, 59.90], [30.20, 60.00], [30.40, 60.00], [30.40, 59.90], [30.20, 59.90]]] } }]
}));
fs.writeFileSync(path.join(dir, 'vendings.csv'), [
  'DisplayNumber;PlaceName;Address;Name;VendingType;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections;Hidden',
  '1001;Точка пустая;Москва, адрес 1;Название 1;relink;10;5;ok;55.75;37.61;0',
  '1002;Точка полная;Москва, адрес 2;Название 2;relink;10;5;ok;55.76;37.62;100',
  '1003;Точка частичная;Москва, адрес 3;Название 3;relink;10;5;not_responding;55.77;37.63;;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]"',
  'ldx-77;Тех аппарат;Москва, адрес 4;Название 4;relink;10;5;ok;55.75;37.61',
  'LDX(123);Тех аппарат 2;Москва, адрес 4а;Название 4а;relink;10;5;ok;55.75;37.61',
  'nas_rus_88;NAS аппарат;Москва, адрес 5;Название 5;relink;10;5;ok;55.75;37.61',
  'NAS RUS 99;NAS аппарат 2;Москва, адрес 5а;Название 5а;relink;10;5;ok;55.75;37.61',
  '1006;LDX Локация;Москва, адрес 5б;Название 5б;relink;10;5;ok;55.75;37.61',
  '1007;Тип ldx;Москва, адрес 5в;Название 5в;ldx;10;5;ok;55.75;37.61;0',
  '1008;Тип nas_rus;Москва, адрес 5г;Название 5г;nas_rus;10;5;ok;55.75;37.61;100',
  '1009;Такси центр;Москва, такси адрес;Название такси;relink;10;5;ok;55.75;37.61;50',
  '1015;Московский многопрофильный научно-клинический центр им. С. П. Боткина корпус;Москва, адрес боткина;Название Боткина;relink;10;10;ok;55.75;37.61;0',
  '1016;Семья Мерман;Москва, адрес мерман;Название Мерман;relink;10;0;ok;55.75;37.61;100',
  '1017;Обычная точка;Москва, Синергия Сокол;Название Сокол;relink;10;10;ok;55.75;37.61;0',
  '1010;ВЭБ Арена;Москва, ВЭБ Арена;Название ВЭБ;relink;10;5;ok;55.75;37.61;50',
  '1004;@склад;Москва, адрес 6;Название 6;relink;10;5;not_responding;55.75;37.61',
  '1005;Вне полигона;Москва, адрес 7;Название 7;relink;10;5;ok;56.10;38.10',
  '1011;Скрытый флагом;Москва, адрес 8;Название 8;relink;10;5;ok;55.75;37.61;50;;true'
].join('\n'));
fs.writeFileSync(path.join(dir, 'vendings_2026_06_01T15_00_00.csv'), 'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent\n9999;Не брать;8;4;ok;55.75;37.61;100\n');
fs.copyFileSync(path.join(dir, 'vendings.csv'), path.join(dir, 'vendings (1).csv'));
const newestVendingsDate = new Date('2026-06-03T15:00:00Z');
const olderVendingsDate = new Date('2026-06-01T15:00:00Z');
fs.utimesSync(path.join(dir, 'vendings.csv'), newestVendingsDate, newestVendingsDate);
fs.utimesSync(path.join(dir, 'vendings_2026_06_01T15_00_00.csv'), olderVendingsDate, olderVendingsDate);
fs.utimesSync(path.join(dir, 'vendings (1).csv'), olderVendingsDate, olderVendingsDate);
fs.copyFileSync(path.join(dir, 'vendings.csv'), path.join(mskDir, 'vendings.csv'));
fs.copyFileSync(path.join(dir, 'vendings (1).csv'), path.join(mskDir, 'vendings (1).csv'));
fs.copyFileSync(path.join(dir, 'vendings.csv'), path.join(mskDir, 'vendings (2).csv'));
fs.writeFileSync(path.join(dir, 'vendings (3).csv'), `${fs.readFileSync(path.join(dir, 'vendings.csv'), 'utf8')}\n3001;СПБ точка;СПБ адрес;СПБ название;relink;8;4;ok;59.95;30.30;50`);
fs.utimesSync(path.join(mskDir, 'vendings.csv'), newestVendingsDate, newestVendingsDate);
fs.utimesSync(path.join(mskDir, 'vendings (1).csv'), olderVendingsDate, olderVendingsDate);
fs.utimesSync(path.join(mskDir, 'vendings (2).csv'), olderVendingsDate, olderVendingsDate);
assert.strictEqual(resolveCityDataDir(mskDir, 'Санкт-Петербург'), path.join(dir, 'spb'));
assert.strictEqual(resolveVendingsDataDir(mskDir), mskDir);
assert.strictEqual(resolveVendingsDataDir(spbDir), spbDir);
fs.writeFileSync(path.join(spbDir, 'vendings.csv'), 'DisplayNumber;PlaceName;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent\n3001;СПБ точка;8;4;ok;59.95;30.30;50\n');
const siblingCityData = buildPolygonStats({ dataDir: mskDir, polygonsDir: mskPolygonsDir, city: 'Санкт-Петербург', polygon: 'spb.geojson', includeMachines: false });
assert.strictEqual(siblingCityData.city, 'Санкт-Петербург');
assert.strictEqual(siblingCityData.stats.total, 1);
const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-legacy-'));
const legacyPolygonsDir = path.join(legacyDir, 'polygons');
fs.mkdirSync(legacyPolygonsDir, { recursive: true });
fs.mkdirSync(path.join(legacyDir, 'msk', 'polygons'), { recursive: true });
fs.copyFileSync(path.join(polygonsDir, 'center.geojson'), path.join(legacyPolygonsDir, 'center.geojson'));
fs.mkdirSync(path.join(legacyDir, 'msk'), { recursive: true });
fs.copyFileSync(path.join(dir, 'vendings.csv'), path.join(legacyDir, 'vendings.csv'));
assert.strictEqual(resolveCityDataDir(legacyDir, 'Москва'), path.join(legacyDir, 'msk'));
assert.strictEqual(resolveCityDataDir(legacyDir, 'Санкт-Петербург'), path.join(legacyDir, 'spb'));
assert.strictEqual(resolveCityPolygonsDir(legacyPolygonsDir, legacyDir, 'Москва'), path.join(legacyDir, 'msk', 'polygons'));
assert.throws(() => buildPolygonStats({ dataDir: legacyDir, polygonsDir: legacyPolygonsDir, city: 'Москва', polygon: 'center.geojson', includeMachines: false }), /Файл vendings\*\.csv не найден/);
fs.copyFileSync(path.join(polygonsDir, 'center.geojson'), path.join(legacyDir, 'msk', 'polygons', 'center.geojson'));
fs.copyFileSync(path.join(dir, 'vendings.csv'), path.join(legacyDir, 'msk', 'vendings.csv'));
assert.strictEqual(resolveCityPolygonsDir(legacyPolygonsDir, legacyDir, 'Москва'), path.join(legacyDir, 'msk', 'polygons'));
const legacyCityPolygonsData = buildPolygonStats({ dataDir: legacyDir, polygonsDir: legacyPolygonsDir, city: 'Москва', polygon: 'center.geojson', includeMachines: false });
assert.strictEqual(legacyCityPolygonsData.vendingsFile, 'vendings.csv');
assert.strictEqual(legacyCityPolygonsData.stats.total, 6);

const rows = parseVendingsForPolygonStats(path.join(dir, 'vendings.csv'));
assert.strictEqual(rows.length, 18);
assert.strictEqual(rows[0].displayNumber, '1001');
assert.strictEqual(rows[0].address, 'Москва, адрес 1');
assert.strictEqual(rows[0].name, 'Название 1');
assert.strictEqual(rows[0].vendingType, 'relink');
assert.strictEqual(rows[0].dustPercent, 0);
assert.strictEqual(rows[0].isEmpty, true);
assert.strictEqual(rows[1].dustPercent, 100);
assert.strictEqual(rows[1].isFull, true);
const cachedRowsAfterMinute = parseVendingsForPolygonStats(path.join(dir, 'vendings.csv'), { now: new Date(Date.now() + 60_000) });
assert.strictEqual(cachedRowsAfterMinute, rows);
assert.strictEqual(rows[0].rawValues, undefined);


const scopedRows = applyNrpNotRespondingScope([
  { displayNumber: '1003', status: 'not_responding', isOfflineOver24h: true },
  { displayNumber: '1012', status: 'not_responding', isOfflineOver24h: true },
  { displayNumber: '1013', status: 'not_responding', isOfflineOver24h: false },
  { displayNumber: '1014', status: 'ok', isOfflineOver24h: false }
], ['1003']);
assert.strictEqual(scopedRows[0].isNrpNotResponding, true);
assert.strictEqual(scopedRows[0].isTransientNotResponding, undefined);
assert.strictEqual(scopedRows[1].isNrpNotResponding, undefined);
assert.strictEqual(scopedRows[1].isTransientNotResponding, undefined);
assert.strictEqual(scopedRows[2].isNrpNotResponding, undefined);
assert.strictEqual(scopedRows[2].isTransientNotResponding, true);
assert.strictEqual(scopedRows[2].originalStatus, 'not_responding');
assert.strictEqual(scopedRows[3].nrpScopeApplied, true);
assert.strictEqual(scopedRows[3].isNrpNotResponding, undefined);

const data = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00') });
assert.strictEqual(data.vendingsFile, 'vendings (2).csv');
assert.strictEqual(data.selectedPolygon, 'center.geojson');
assert.strictEqual(data.stats.total, 6);
assert.strictEqual(data.stats.online, 5);
assert.strictEqual(data.stats.notResponding, 0);
assert.strictEqual(data.stats.availabilityTotal, 5);
assert.strictEqual(data.stats.availabilityPercent, 100);
assert.strictEqual(data.stats.empty, 1);
assert.strictEqual(data.stats.emptyPercent, 16.67);
assert.strictEqual(data.stats.full, 1);
assert.strictEqual(data.stats.fullPercent, 16.67);
assert.deepStrictEqual(data.stats.excluded, { vendingType: 2, machinePrefix: 5, taxi: 1, statsLocation: 3, webArena: 1, notResponding: 1, hiddenLocation: 2, invalidCoordinates: 0, outsidePolygon: 1 });
const noNrpOfflineData = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: [] });
assert.strictEqual(noNrpOfflineData.stats.total, 7);
assert.strictEqual(noNrpOfflineData.stats.notResponding, 1);
assert.strictEqual(noNrpOfflineData.stats.availabilityTotal, 6);
assert.strictEqual(noNrpOfflineData.stats.availabilityPercent, 83.33);
assert.strictEqual(noNrpOfflineData.stats.excluded.notResponding, 0);
assert.deepStrictEqual(noNrpOfflineData.stats.notRespondingSources, { inNrp: 0, over24WithoutNrp: 1, hiddenUnder24WithoutNrp: 1 });
assert.strictEqual(noNrpOfflineData.machines.find((item) => item.displayNumber === '1003').status, 'not_responding');
const nrpOfflineData = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: ['1003'] });
assert.strictEqual(nrpOfflineData.stats.total, 6);
assert.strictEqual(nrpOfflineData.stats.excluded.notResponding, 1);
assert.strictEqual(nrpOfflineData.stats.notResponding, 0);
assert.strictEqual(nrpOfflineData.stats.availabilityPercent, 100);
assert.strictEqual(nrpOfflineData.stats.full, 1);
assert.deepStrictEqual(nrpOfflineData.stats.notRespondingSources, { inNrp: 1, over24WithoutNrp: 0, hiddenUnder24WithoutNrp: 1 });
const fullNrpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-full-nrp-'));
const fullNrpCityDir = path.join(fullNrpDir, 'msk');
const fullNrpPolygonsDir = path.join(fullNrpCityDir, 'polygons');
fs.mkdirSync(fullNrpPolygonsDir, { recursive: true });
fs.writeFileSync(path.join(fullNrpPolygonsDir, 'center.geojson'), centerGeoJson);
fs.writeFileSync(path.join(fullNrpCityDir, 'vendings.csv'), [
  'DisplayNumber;PlaceName;Address;Name;VendingType;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections',
  '2001;Обычная точка;Москва, адрес 1;Название 1;relink;10;5;ok;55.75;37.61;50',
  '2002;Полный НРП;Москва, адрес 2;Название 2;relink;10;0;not_responding;55.76;37.62;100;"[{""disconnection_time"":""2026-06-01T10:00:00+03:00""}]"'
].join('\n'));
const fullWithoutNrpData = buildPolygonStats({ dataDir: fullNrpDir, polygonsDir: fullNrpPolygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: [] });
assert.strictEqual(fullWithoutNrpData.stats.full, 1);
assert.strictEqual(fullWithoutNrpData.stats.availabilityPercent, 50);
const fullWithNrpData = buildPolygonStats({ dataDir: fullNrpDir, polygonsDir: fullNrpPolygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: ['2002'] });
assert.strictEqual(fullWithNrpData.stats.total, 1);
assert.strictEqual(fullWithNrpData.stats.full, 0);
assert.strictEqual(fullWithNrpData.stats.fullPercent, 0);
assert.strictEqual(fullWithNrpData.stats.availabilityPercent, 100);
const onlineNrpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-online-nrp-'));
const onlineNrpCityDir = path.join(onlineNrpDir, 'msk');
const onlineNrpPolygonsDir = path.join(onlineNrpCityDir, 'polygons');
fs.mkdirSync(onlineNrpPolygonsDir, { recursive: true });
fs.writeFileSync(path.join(onlineNrpPolygonsDir, 'center.geojson'), centerGeoJson);
fs.writeFileSync(path.join(onlineNrpCityDir, 'vendings.csv'), [
  'DisplayNumber;PlaceName;Address;Name;VendingType;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent;Disconnections',
  '2101;Пустой онлайн НРП;Москва, адрес 1;Название 1;relink;10;10;ok;55.75;37.61;0;',
  '2102;Полный онлайн НРП;Москва, адрес 2;Название 2;relink;10;0;ok;55.76;37.62;100;',
  '2103;Обычная онлайн;Москва, адрес 3;Название 3;relink;10;5;ok;55.77;37.63;50;'
].join('\n'));
const onlineWithoutNrpData = buildPolygonStats({ dataDir: onlineNrpDir, polygonsDir: onlineNrpPolygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: [] });
const onlineWithNrpData = buildPolygonStats({ dataDir: onlineNrpDir, polygonsDir: onlineNrpPolygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: ['2101', '2102'] });
assert.strictEqual(onlineWithNrpData.stats.total, onlineWithoutNrpData.stats.total);
assert.strictEqual(onlineWithNrpData.stats.empty, onlineWithoutNrpData.stats.empty);
assert.strictEqual(onlineWithNrpData.stats.full, onlineWithoutNrpData.stats.full);
assert.strictEqual(onlineWithNrpData.stats.availabilityTotal, onlineWithoutNrpData.stats.availabilityTotal);
assert.strictEqual(onlineWithNrpData.stats.availabilityPercent, onlineWithoutNrpData.stats.availabilityPercent);
const scopedNrpData = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center.geojson', now: new Date('2026-06-03T12:00:00+03:00'), nrpDisplayNumbers: ['1003', '1005', '999999'] });
assert.strictEqual(scopedNrpData.stats.nrpPolygonScope.activeOnSite, 3);
assert.strictEqual(scopedNrpData.stats.nrpPolygonScope.matchedVendings, 2);
assert.strictEqual(scopedNrpData.stats.nrpPolygonScope.matchedSelectedPolygon, 1);
assert.strictEqual(scopedNrpData.stats.nrpPolygonScope.excludedFromSelectedPolygon, 1);
assert.strictEqual(scopedNrpData.stats.nrpPolygonScope.outsideSelectedPolygon, 1);
assert.strictEqual(scopedNrpData.stats.nrpPolygonScope.notInVendings, 1);
assert.strictEqual(scopedNrpData.stats.nrpInfo.totalNotRespondingOnPolygon, 2);
assert.strictEqual(scopedNrpData.stats.nrpInfo.inDbOnPolygon, 1);
assert.strictEqual(scopedNrpData.stats.nrpInfo.offlineOver24h, 1);
assert.strictEqual(scopedNrpData.stats.nrpInfo.offlineOver24hInDb, 1);
assert.strictEqual(scopedNrpData.stats.nrpInfo.offlineUnder24h, 1);
assert.deepStrictEqual(scopedNrpData.stats.nrpInfo.onlineInDbNumbers, []);
const swappedPolygonStats = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center-swapped.geojson', includeMachines: false });
assert.strictEqual(swappedPolygonStats.stats.total, 6);
assert.strictEqual(swappedPolygonStats.stats.excluded.outsidePolygon, 1);
assert.ok(Array.isArray(data.polygonBreakdown));
const matchedCenterBucket = data.polygonBreakdown.find((item) => item.stats.total === 6);
assert.ok(['center.geojson', 'center-swapped.geojson'].includes(matchedCenterBucket.polygon));
assert.strictEqual(matchedCenterBucket.stats.critical, 2);
const hiddenExport = buildHiddenMachinesExport({ dataDir: dir, polygonsDir, polygon: 'center.geojson' });
assert.strictEqual(hiddenExport.count, 2);
assert.ok(hiddenExport.headers.includes('Hidden'));
assert.ok(hiddenExport.csv.includes('excluded_reason;nrpInDb;offlineDurationHours;availabilityImpact;publicMapVisibility;DisplayNumber;PlaceName'));
assert.ok(hiddenExport.csv.includes('1011;Скрытый флагом'));
assert.ok(hiddenExport.csv.includes("1004;'@склад"));
const excludedExport = buildExcludedMachinesExport({ dataDir: dir, polygonsDir, polygon: 'center.geojson' });
assert.strictEqual(excludedExport.count, 15);
assert.ok(excludedExport.csv.includes('VendingType;no;;included;hidden;1007;Тип ldx'));
assert.ok(excludedExport.headers.includes('nrpInDb'));
assert.ok(excludedExport.headers.includes('publicMapVisibility'));
assert.ok(excludedExport.csv.includes('not_responding;no;'));
assert.ok(excludedExport.csv.includes('1003;Точка частичная'));
assert.ok(excludedExport.csv.includes('Такси;no;;included;hidden;1009;Такси центр'));
assert.ok(excludedExport.csv.includes('Исключенная локация;no;;included;hidden;1015;Московский многопрофильный научно-клинический центр им. С. П. Боткина корпус'));
assert.ok(excludedExport.csv.includes('Исключенная локация;no;;included;hidden;1016;Семья Мерман'));
assert.ok(excludedExport.csv.includes('Исключенная локация;no;;included;hidden;1017;Обычная точка'));
assert.ok(excludedExport.csv.includes('ВЭБ Арена из доступности;no;;excluded;hidden;1010;ВЭБ Арена'));
assert.strictEqual((excludedExport.csv.match(/1004;'@склад/g) || []).length, 1);
assert.ok(excludedExport.csv.includes("1004;'@склад"));
assert.ok(!excludedExport.csv.includes("not_responding;1004;'@склад"));
const noNrpExcludedExport = buildExcludedMachinesExport({ dataDir: dir, polygonsDir, polygon: 'center.geojson', nrpDisplayNumbers: [] });
assert.ok(!noNrpExcludedExport.csv.includes('not_responding;no;;excluded;hidden;1003;Точка частичная'));
const nrpExcludedExport = buildExcludedMachinesExport({ dataDir: dir, polygonsDir, polygon: 'center.geojson', nrpDisplayNumbers: ['1003'] });
assert.ok(nrpExcludedExport.csv.includes('not_responding;yes;'));
assert.strictEqual(data.listLimit.total, 4);
assert.ok(data.machines.every((item) => !/^ldx/i.test(String(item.displayNumber))));
assert.ok(data.machines.every((item) => !/^nas[\s_-]?rus/i.test(String(item.displayNumber))));
assert.ok(data.machines.every((item) => !/^ldx/i.test(String(item.placeName))));
assert.ok(data.machines.every((item) => !/^(ldx|nas_rus)$/i.test(String(item.vendingType))));
const offlineMachine = data.machines.find((item) => item.status === 'not_responding');
assert.ok(offlineMachine);
assert.strictEqual(offlineMachine.isOfflineOver24h, true);
assert.ok(Number(offlineMachine.offlineHours) > 24);
assert.ok(offlineMachine.offlineSince);
assert.ok(Array.isArray(data.mapPolygons));
assert.strictEqual(data.mapPolygons[0].name, 'center.geojson');
assert.ok(data.machines.every((item) => !String(item.placeName).startsWith('@')));
assert.ok(data.machines.every((item) => !/такси/i.test([item.displayNumber, item.placeName, item.address, item.name, item.vendingType, item.rawText].join(' '))));
assert.ok(data.machines.every((item) => !/ММНКЦ|Московский многопрофильный|Семья Мерман|Синергия Сокол/i.test([item.displayNumber, item.placeName, item.address, item.name, item.vendingType, item.rawText].join(' '))));
const statsOnly = buildPolygonStats({ dataDir: dir, polygonsDir, polygon: 'center.geojson', includeMachines: false });
assert.strictEqual(statsOnly.machines, undefined);
const snapshot = buildPolygonStatsSnapshot({ dataDir: dir, polygonsDir, capturedAt: new Date('2026-06-01T15:00:00.000Z') });
assert.strictEqual(snapshot.snapshotDate, '2026-06-01');
assert.strictEqual(snapshot.polygons.length, 3);
assert.strictEqual(snapshot.polygons.find((item) => item.stats.total === 6).stats.total, 6);
const historyPath = path.join(mskDir, 'polygon-stats-history.json');
recordPolygonStatsSnapshot({ dataDir: dir, historyPath, snapshot });
recordPolygonStatsSnapshot({ dataDir: dir, polygonsDir, historyPath, capturedAt: new Date('2026-06-02T15:00:00.000Z') });
const historyView = buildPolygonStatsHistoryView({ dataDir: dir, historyPath, polygon: 'center.geojson', limit: 10 });
assert.strictEqual(historyView.history.length, 2);
assert.strictEqual(historyView.history[0].stats.fullPercent, 16.67);
const monthlyPath = path.join(mskDir, 'polygon-stats-monthly-averages.json');
const monthlyResult = recordPolygonStatsMonthlyAverage({ dataDir: dir, historyPath, monthlyPath, month: '2026-06', generatedAt: new Date('2026-07-01T15:30:00.000Z') });
assert.strictEqual(monthlyResult.average.month, '2026-06');
assert.strictEqual(monthlyResult.average.polygons.find((item) => item.polygon === 'center.geojson').sampleCount, 2);
const monthlyView = buildPolygonStatsMonthlyAverageView({ dataDir: dir, monthlyPath, polygon: 'center.geojson' });
assert.strictEqual(monthlyView.average.stats.fullPercent, 16.67);

const largeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-stats-large-'));
const largeMskDir = path.join(largeDir, 'msk');
const largePolygonsDir = path.join(largeMskDir, 'polygons');
fs.mkdirSync(largePolygonsDir, { recursive: true });
fs.writeFileSync(path.join(largePolygonsDir, 'all.geojson'), JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[37.60, 55.70], [37.60, 55.80], [37.70, 55.80], [37.70, 55.70], [37.60, 55.70]]] } }]
}));
const largeRows = ['DisplayNumber;PlaceName;Address;Name;VendingType;CellsTotal;FreeCellsCount;Status;LocationLatitude;LocationLongitude;DustinessPercent'];
for (let i = 0; i < 1005; i += 1) {
  largeRows.push(`${90000 + i};Точка ${i};Адрес ${i};Название ${i};relink;10;5;ok;55.75;37.61;50`);
}
fs.writeFileSync(path.join(largeMskDir, 'vendings.csv'), largeRows.join('\n'));
const allPolygonsData = buildPolygonStats({ dataDir: largeDir, polygonsDir: largePolygonsDir, polygon: 'all.geojson' });
assert.strictEqual(allPolygonsData.stats.total, 1005);
assert.strictEqual(allPolygonsData.machines.length, 1005);
assert.strictEqual(allPolygonsData.listLimit.applied, false);
assert.strictEqual(allPolygonsData.listLimit.returned, 1005);
const noPolygonData = buildPolygonStats({ dataDir: largeDir, polygonsDir: largePolygonsDir });
assert.strictEqual(noPolygonData.stats.total, 1005);
assert.strictEqual(noPolygonData.machines.length, 1000);
assert.strictEqual(noPolygonData.listLimit.applied, true);
assert.strictEqual(noPolygonData.listLimit.returned, 1000);

console.log('polygonStatsService.test.js passed');
