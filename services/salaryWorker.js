const { parentPort, workerData } = require('worker_threads');
const { calculateSalary } = require('./salaryCalculator');
(async () => {
  const result = await calculateSalary(workerData.filePath, require('fs'), workerData.interval, workerData.fileType, workerData.settings,
    { ...workerData.options, background: false, onProgress: progress => parentPort.postMessage({ progress }) });
  parentPort.postMessage({ progress: { stage: 'formatting', percent: 80 } });
  const formatted = workerData.options.formatReport ? require('./salaryReportResult').formatSalaryResult(result, workerData.options.cityMeta || {}) : result;
  parentPort.postMessage({ result: formatted });
})().catch(error => parentPort.postMessage({ error: error.message, status: error.status }));
