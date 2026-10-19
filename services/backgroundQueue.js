const { Worker } = require('worker_threads');
const path = require('path');
function createBackgroundQueue({ limit = 2, waitMs = 120000, runMs = 300000, WorkerClass = Worker } = {}) {
  const queues = { interactive: [], batch: [] };
  const activeByLane = { interactive: 0, batch: 0 };
  let active = 0;
  const busy = message => Object.assign(new Error(message), { status: 503 });
  function run(file, data, onProgress) {
    const lane = ['salaryWorker.js','operationImportWorker.js'].includes(path.basename(file)) ? 'batch' : 'interactive';
    if (queues[lane].length >= (lane === 'batch' ? 4 : 8)) return Promise.reject(busy('Очередь расчётов заполнена. Повторите позже.'));
    return new Promise((resolve, reject) => {
      const job = { file, data, onProgress, resolve, reject, lane };
      job.timer = setTimeout(() => {
        const index = queues[lane].indexOf(job);
        if (index < 0) return;
        queues[lane].splice(index, 1); reject(busy('Превышено время ожидания расчёта')); drain();
      }, waitMs);
      queues[lane].push(job); drain();
    });
  }
  function drain() {
    while (active < limit) {
      const batchReady = queues.batch.length && activeByLane.batch < Math.max(1, limit - 1);
      const lane = batchReady && (activeByLane.interactive > 0 || !queues.interactive.length) ? 'batch' : queues.interactive.length ? 'interactive' : null;
      if (!lane) return;
      const job = queues[lane].shift(); clearTimeout(job.timer);
      active++; activeByLane[lane]++;
      const startedAt = process.hrtime.bigint();
      let worker, result, failure;
      try { worker = new WorkerClass(job.file, { workerData: job.data, ...(path.basename(job.file) === 'operationImportWorker.js' ? { resourceLimits: { maxOldGenerationSizeMb: 512 } } : {}) }); }
      catch (error) { active--; activeByLane[lane]--; job.reject(error); continue; }
      worker.on('message', message => {
        if (message.progress) { try { job.onProgress?.(message.progress); } catch (_) {} }
        else if (message.error) failure = Object.assign(new Error(message.error), { status: message.status });
        else result = message.result;
      });
      worker.on('error', error => { failure = error; });
      const timeout = setTimeout(() => { failure = busy('Расчёт превысил допустимое время'); void worker.terminate(); }, runMs);
      worker.once('exit', code => {
        clearTimeout(timeout); active--; activeByLane[lane]--;
        require('./observability').recordOperationDuration('worker.task', startedAt, { worker: path.basename(job.file), lane });
        if (failure || code !== 0 || result === undefined) job.reject(failure || new Error('Расчёт завершился без результата'));
        else job.resolve(result);
        drain();
      });
    }
  }
  return { run, stats: () => ({ active, queued: queues.interactive.length + queues.batch.length, limit, lanes: {
    interactive: { active: activeByLane.interactive, queued: queues.interactive.length }, batch: { active: activeByLane.batch, queued: queues.batch.length }
  } }) };
}
const queue = createBackgroundQueue({ limit: Math.max(1, Math.min(2, Number(process.env.BACKGROUND_WORKERS) || 2)) });
module.exports = { runBackground: queue.run, backgroundQueueStats: queue.stats, createBackgroundQueue };
