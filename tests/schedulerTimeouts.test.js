const assert = require('assert');
const { MAX_SAFE_TIMEOUT_MS, millisecondsUntilNextMonthlyRun, setManagedTimeout, runScheduledForActiveCities } = require('../server');

const longMonthlyDelay = millisecondsUntilNextMonthlyRun('15:30', new Date('2026-06-02T00:00:00.000Z'));
assert.ok(longMonthlyDelay > MAX_SAFE_TIMEOUT_MS, 'monthly delay should demonstrate the long-timeout case');

const originalSetTimeout = global.setTimeout;
const calls = [];
global.setTimeout = (callback, delay) => {
  calls.push({ callback, delay });
  return { unref() {} };
};
try {
  let fired = false;
  const app = { locals: {} };
  setManagedTimeout(app, 'testTimer', () => { fired = true; }, MAX_SAFE_TIMEOUT_MS + 1234);
  assert.strictEqual(calls[0].delay, MAX_SAFE_TIMEOUT_MS);
  assert.strictEqual(app.locals.testTimer && typeof app.locals.testTimer.unref, 'function');
  calls[0].callback();
  assert.strictEqual(calls[1].delay, 1234);
  assert.strictEqual(fired, false);
  calls[1].callback();
  assert.strictEqual(fired, true);
} finally {
  global.setTimeout = originalSetTimeout;
}
(async () => {
  const scheduledLogs = [];
  const scheduled = await runScheduledForActiveCities({
    targetApp: { locals: {} },
    cities: [
      { name: 'Москва', isActive: true },
      { name: 'Санкт-Петербург', isActive: true },
      { name: 'Сочи', isActive: true }
    ],
    jobName: 'тестовой задачи',
    logger: { error: (...args) => scheduledLogs.push(args.join(' ')) },
    runCity: async (_app, cityName) => {
      if (cityName === 'Санкт-Петербург') throw new Error('city boom');
      return { city: cityName, ok: true };
    }
  });
  assert.deepStrictEqual(scheduled.results.map((item) => item.city), ['Москва', 'Сочи']);
  assert.deepStrictEqual(scheduled.errors, [{ city: 'Санкт-Петербург', error: 'city boom' }]);
  assert.ok(scheduledLogs.some((line) => line.includes('Санкт-Петербург') && line.includes('city boom')));
  console.log('schedulerTimeouts.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
