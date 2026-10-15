const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createReportPhotoProcessor, photoConcurrency } = require('../services/reportPhotoService');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('concurrency setting is an explicit opt-in capped at two', () => {
  assert.equal(photoConcurrency('2'), 2); assert.equal(photoConcurrency(2), 2);
  for (const value of ['', '0', '-1', '1', '3', '100', '2.5', 'auto', 'Infinity']) assert.equal(photoConcurrency(value), 1);
});

test('one shared queue bounds concurrent requests and preserves per-report result order', async () => {
  let active = 0, peak = 0;
  const pending = [], started = [];
  const processPhotos = createReportPhotoProcessor({ concurrency: 2, processPhoto: file => {
    active++; peak = Math.max(peak, active); started.push(file);
    return new Promise(resolve => pending.push(() => { active--; resolve('done-' + file); }));
  } });
  const first = processPhotos(['a', 'b', 'c']), second = processPhotos(['d', 'e', 'f']);
  await tick(); assert.equal(started.length, 2);
  pending.pop()(); await tick(); assert.equal(started.length, 3);
  while (pending.length) { pending.shift()(); await tick(); }
  assert.deepEqual(await first, ['done-a', 'done-b', 'done-c']);
  assert.deepEqual(await second, ['done-d', 'done-e', 'done-f']); assert.equal(peak, 2); assert.equal(active, 0);
});

test('failure stops unscheduled files, waits for an in-flight conversion and releases capacity', async () => {
  let fail, finish, settled = false;
  const started = [];
  const processPhotos = createReportPhotoProcessor({ concurrency: 2, processPhoto: file => {
    started.push(file);
    if (file === 'broken') return new Promise((_resolve, reject) => { fail = reject; });
    if (file === 'slow') return new Promise(resolve => { finish = resolve; });
    return Promise.resolve(file);
  } });
  const pending = processPhotos(['broken', 'slow', 'must-not-start']).then(() => { throw new Error('unexpected success'); }, error => { settled = true; return error; });
  await tick(); fail(Object.assign(new Error('invalid image'), { status: 400 }));
  await tick(); assert.equal(settled, false); assert.deepEqual(started, ['broken', 'slow']);
  finish('finished writing'); assert.equal((await pending).status, 400);
  assert.deepEqual(await processPhotos(['next', 'last']), ['next', 'last']);
});

test('default serial mode does not start a second decode while the first is running', async () => {
  const started = [], pending = [];
  const processPhotos = createReportPhotoProcessor({ processPhoto: file => new Promise(resolve => { started.push(file); pending.push(() => resolve(file)); }) });
  const first = processPhotos(['a', 'b']), second = processPhotos(['c']);
  await tick(); assert.deepEqual(started, ['a']);
  while (pending.length) { pending.shift()(); await tick(); }
  assert.deepEqual(await first, ['a', 'b']); assert.deepEqual(await second, ['c']);
  assert.deepEqual(await processPhotos([]), []);
});
