const { parentPort, workerData } = require('worker_threads');
try {
  let result;
  if (workerData.mode === 'parse') result = require(workerData.module).parseTasks(workerData.file, new Date(workerData.now));
  else {
    result = {};
    const { buildTasksPolygonStats } = require('./tasksPolygonStats');
    for (const config of workerData.configs) {
      try { result[config.city] = buildTasksPolygonStats({ ...config, now: new Date(workerData.now) }); }
      catch (error) { result[config.city] = { error: error.message }; }
    }
  }
  parentPort.postMessage({ result });
} catch (error) { parentPort.postMessage({ error: error.message }); }
