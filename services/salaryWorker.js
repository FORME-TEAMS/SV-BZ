const { parentPort, workerData } = require('worker_threads');
const { calculateSalary } = require('./salaryCalculator');
(async () => {
  const result = await calculateSalary(workerData.filePath, require('fs'), workerData.interval, workerData.fileType, workerData.settings,
    { ...workerData.options, background: false, onProgress: progress => parentPort.postMessage({ progress }) });
  parentPort.postMessage({ progress: { stage: 'formatting', percent: 80 } });
  const formatted = workerData.options.formatReport ? require('./salaryReportResult').formatSalaryResult(result, workerData.options.cityMeta || {}) : result;
  if (workerData.options.resultFiles) {
    const fs = require('fs/promises'), path = require('path');
    const { directory, id } = workerData.options.resultFiles;
    await fs.mkdir(directory, { recursive: true });
    const csvPath = path.join(directory, id + '.csv'), resultPath = path.join(directory, id + '.result.json');
    const { csv, employeesData, ...summary } = formatted;
    try {
      await fs.writeFile(csvPath + '.tmp', csv); await fs.rename(csvPath + '.tmp', csvPath);
      await fs.writeFile(resultPath + '.tmp', JSON.stringify({ success: true, ...summary, employees: employeesData, downloadUrl: '/api/salary/jobs/' + id + '/csv', ...workerData.options.cityMeta, salarySettings: workerData.settings, salarySettingsSource: { source: 'settings', updatedAt: new Date().toISOString() } })); await fs.rename(resultPath + '.tmp', resultPath);
    } catch (error) {
      await Promise.all([csvPath, resultPath, csvPath + '.tmp', resultPath + '.tmp'].map(file => fs.rm(file, { force: true }).catch(() => {}))); throw error;
    }
    parentPort.postMessage({ result: { storedResult: true } });
  } else parentPort.postMessage({ result: formatted });
})().catch(error => parentPort.postMessage({ error: error.message, status: error.status }));
