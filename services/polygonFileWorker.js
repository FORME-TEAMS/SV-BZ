const { parentPort, workerData } = require('worker_threads');
const path = require('path');
(async () => {
  const methods = new Set(['recordPolygonStatsSnapshot', 'recordPolygonStatsMonthlyAverage', 'buildPolygonStatsHistoryView', 'buildPolygonStatsMonthlyAverageView']);
  if (!methods.has(workerData.method)) throw Error('Unknown polygon file operation');
  let release;
  try {
    if (workerData.method.startsWith('record')) {
      const root = workerData.options.dataDir || path.join(process.cwd(), 'data');
      const identity = require('crypto').createHash('sha256').update(JSON.stringify([workerData.options.city || '', workerData.options.historyPath || '', workerData.options.monthlyPath || ''])).digest('hex');
      release = await require('./fileLease').acquireFileLease(path.join(root, '.polygon-history-' + identity + '.lock'));
    }
    const result = require('./polygonStatsService')[workerData.method](workerData.options);
    parentPort.postMessage({ result });
  } finally { if (release) await release(); }
})().catch(error => parentPort.postMessage({ error: error.message, status: error.status }));
