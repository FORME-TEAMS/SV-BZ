const assert = require('assert');
const fs = require('fs');
const { checkSupervisorOfflineMachines, formatOfflineAlert, getSupervisorAlertIntervalMs, machineChunks, machineKey, millisecondsUntilNextSupervisorAlert, pointInGeometry, readAlertConfig } = require('../services/supervisorOfflineAlertsService');

const square = { type: 'Polygon', coordinates: [[[37, 55], [38, 55], [38, 56], [37, 56], [37, 55]]] };
const serverSource = fs.readFileSync('server.js', 'utf8');
const sent = [];
const config = readAlertConfig();

assert.strictEqual(pointInGeometry(37.5, 55.5, square), true);
assert.strictEqual(pointInGeometry(39, 55.5, square), false);
assert.strictEqual(machineKey('Москва', '100.0'), machineKey('москва', '100'));
assert.deepStrictEqual(config.telegram, { botToken: '', chatId: '', apiBaseUrl: 'https://api.telegram.org', timeoutMs: 15000 });
assert.strictEqual(config.scheduleIntervalMinutes, 5);
assert.strictEqual(getSupervisorAlertIntervalMs(), 5 * 60_000);
assert.deepStrictEqual(machineChunks(Array.from({ length: 26 }), 25).map((chunk) => chunk.length), [25, 1]);
assert.strictEqual(millisecondsUntilNextSupervisorAlert(new Date('2026-08-10T07:00:00Z')), 60 * 60 * 1000);
assert.strictEqual(millisecondsUntilNextSupervisorAlert(new Date('2026-08-10T08:00:00Z')), 4 * 60 * 60 * 1000);
assert.ok(serverSource.includes('scheduleSupervisorOfflineAlerts(app)'));
assert.ok(serverSource.includes("getSupervisorAlertIntervalMs(targetApp.locals.supervisorOfflineAlertsConfigPath)"));

(async () => {
  const result = await checkSupervisorOfflineMachines({ locals: { polygonStatsDataDir: '/tmp/data' } }, {
    scopes: [{ city: 'Москва', polygon: 'СВ Тест', mention: '@supervisor_test', geometries: [square] }],
    listNrpRecords: async () => [{ city: 'Москва', displayNumber: '1002' }],
    getVendingsIndex: () => ({
      source: { file: 'vendings (9).csv' },
      rows: [
        { displayNumber: '1001', lat: 55.5, lon: 37.5, isOfflineOver24h: true, offlineHours: 30, placeName: 'Точка 1', address: 'Адрес 1' },
        { displayNumber: '1002', lat: 55.5, lon: 37.5, isOfflineOver24h: true, offlineHours: 50 },
        { displayNumber: '1003', lat: 55.5, lon: 37.5, isOfflineOver24h: false },
        { displayNumber: '1004', lat: 54.5, lon: 37.5, isOfflineOver24h: true },
      ],
    }),
    config: { telegram: { botToken: 'test-token', chatId: '-100123' }, supervisors: [] },
    sendNotification: async (text, telegram) => { sent.push({ text, telegram }); return { sent: true }; },
  });

  assert.strictEqual(result.checkedScopes, 1);
  assert.strictEqual(result.alerts.length, 1);
  assert.deepStrictEqual(result.alerts[0].machines.map((machine) => machine.displayNumber), ['1001']);
  assert.deepStrictEqual(sent[0].telegram, { botToken: 'test-token', chatId: '-100123' });
  assert.match(sent[0].text, /@supervisor_test/);
  assert.match(sent[0].text, /1001/);
  assert.match(sent[0].text, /vendings \(9\)\.csv/);
  assert.doesNotMatch(sent[0].text, /1002/);
  assert.match(formatOfflineAlert({ mention: '@sv', polygon: 'П1', city: 'Москва' }, [], {}), /Не заведены в НРП: 0/);
})().then(() => console.log('supervisorOfflineAlertsService.test.js passed')).catch((error) => {
  console.error(error);
  process.exit(1);
});
