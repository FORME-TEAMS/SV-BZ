const assert = require('assert');
const { createVendingsPrewarmQueue } = require('../server');

let releaseFirst;
let calls = 0;
const queue = createVendingsPrewarmQueue(async () => {
  calls += 1;
  if (calls === 1) await new Promise((resolve) => { releaseFirst = resolve; });
});

(async () => {
  const first = queue.run();
  assert.deepStrictEqual(queue.state(), { running: true, queued: false });
  const second = await queue.run();
  assert.deepStrictEqual(second, { queued: true });
  assert.deepStrictEqual(queue.state(), { running: true, queued: true });
  releaseFirst();
  const firstResult = await first;
  assert.deepStrictEqual(firstResult, { queued: false });
  assert.strictEqual(calls, 2, 'queued prewarm should run exactly once after active rebuild finishes');
  assert.deepStrictEqual(queue.state(), { running: false, queued: false });
  console.log('vendingsPrewarmQueue.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
