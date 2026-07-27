const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkPolygonStatsNewPoints, newPointsTelegramText, pointKey } = require('../services/polygonStatsNewPointsService');
const serverSource = fs.readFileSync('server.js', 'utf8');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'polygon-new-points-'));
const statePath = path.join(dir, 'state.json');
const app = { locals: { polygonStatsDataDir: dir, polygonStatsNewPointsStatePath: statePath } };
const first = { displayNumber: '1001', city: 'Москва', placeName: 'Точка 1', address: 'Адрес 1', status: 'ok' };
const second = { displayNumber: '1002', city: 'Москва', placeName: 'Точка 2', address: 'Адрес 2', status: 'ok' };
const sent = [];

assert.ok(serverSource.includes('schedulePolygonStatsNewPointNotifications(app)'));
assert.ok(serverSource.includes('POLYGON_STATS_NEW_POINTS_INTERVAL_MS'));
assert.ok(serverSource.includes('POLYGON_STATS_NEW_POINTS_STATE_PATH'));

(async () => {
  try {
    let result = await checkPolygonStatsNewPoints(app, {
      collectPoints: () => new Map([[pointKey(first), first]]),
      sendNotification: async (text) => { sent.push(text); return { sent: true }; },
      now: new Date('2026-07-27T10:00:00Z'),
    });
    assert.strictEqual(result.initialized, true);
    assert.strictEqual(sent.length, 0, 'first launch should establish a baseline without a flood');

    result = await checkPolygonStatsNewPoints(app, {
      collectPoints: () => new Map([[pointKey(first), first], [pointKey(second), second]]),
      sendNotification: async (text) => { sent.push(text); return { sent: true }; },
      now: new Date('2026-07-27T10:05:00Z'),
    });
    assert.deepStrictEqual(result.newPoints.map((point) => point.displayNumber), ['1002']);
    assert.strictEqual(result.sent, true);
    assert.match(sent[0], /1002/);
    assert.match(sent[0], /Точка 2/);

    result = await checkPolygonStatsNewPoints(app, {
      collectPoints: () => new Map([[pointKey(first), first], [pointKey(second), second]]),
      sendNotification: async (text) => { sent.push(text); return { sent: true }; },
      now: new Date('2026-07-27T10:10:00Z'),
    });
    assert.strictEqual(result.newPoints.length, 0);
    assert.strictEqual(sent.length, 1, 'the same point should not be sent twice');
    assert.match(newPointsTelegramText([second]), /Новые точки/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().then(() => console.log('polygonStatsNewPointsService.test.js passed')).catch((error) => {
  console.error(error);
  process.exit(1);
});
