const { parentPort, workerData } = require('worker_threads');
require('./operationImportPrepare').prepare(workerData).then(
  result => parentPort.postMessage({ result }),
  error => parentPort.postMessage({ error: error.status === 400 ? error.message : 'Не удалось подготовить файл. Проверьте доступность временного каталога и повторите загрузку.', status: error.status || 500 })
);
