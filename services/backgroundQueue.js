const { Worker } = require('worker_threads');
const waiting = [];
let active = 0;
const limit = Math.max(1, Math.min(2, Number(process.env.BACKGROUND_WORKERS) || 1));
function runBackground(file, data, onProgress) {
  if (waiting.length >= 8) return Promise.reject(Object.assign(new Error('Очередь расчётов заполнена. Повторите позже.'), { status: 503 }));
  return new Promise((resolve, reject) => { waiting.push({ file, data, onProgress, resolve, reject, enqueuedAt: Date.now() }); drain(); });
}
function drain() {
  while (active < limit && waiting.length) {
    const job = waiting.shift();
    if (Date.now() - job.enqueuedAt > 120000) { job.reject(Object.assign(new Error('Превышено время ожидания расчёта'), { status: 503 })); continue; }
    active++;
    const startedAt = process.hrtime.bigint();
    let worker;
    try { worker = new Worker(job.file, { workerData: job.data }); }
    catch (error) { active--; job.reject(error); continue; }
    let result, failure;
    worker.on('message', message => {
      if (message.progress) job.onProgress?.(message.progress);
      else if (message.error) failure = Object.assign(new Error(message.error), { status: message.status });
      else result = message.result;
    });
    worker.on('error', error => { failure = error; });
    const timeout = setTimeout(() => { failure = Object.assign(new Error('Расчёт превысил допустимое время'), { status: 503 }); void worker.terminate(); }, 5 * 60 * 1000);
    worker.once('exit', code => {
      clearTimeout(timeout); active--;
      require('./observability').recordOperationDuration('worker.task', startedAt, { worker: require('path').basename(job.file), queued: waiting.length });
      if (failure || code !== 0 || result === undefined) job.reject(failure || new Error('Расчёт завершился без результата'));
      else job.resolve(result);
      drain();
    });
  }
}
module.exports = { runBackground, backgroundQueueStats: () => ({ active, queued: waiting.length, limit }) };
