const assert = require('assert');
const { MAX_SAFE_TIMEOUT_MS, millisecondsUntilNextMonthlyRun, setManagedTimeout } = require('../server');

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
console.log('schedulerTimeouts.test.js passed');
