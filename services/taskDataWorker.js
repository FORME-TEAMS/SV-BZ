const { parentPort, workerData } = require('worker_threads');
try {
  let result;
  if (workerData.mode === 'parse') result = require(workerData.module).parseTasks(workerData.file, new Date(workerData.now));
  else if (workerData.mode === 'polygon') {
    const { buildPolygonStats } = require('./polygonStatsService');
    const { resolveCity } = require('./cityDirectory');
    result = workerData.configs.map(config => {
      const nrpDisplayNumbers = new Set(workerData.nrp.filter(([city]) => !city || resolveCity(city) === config.city).flatMap(([, number]) => { const raw = String(number || '').trim(); const compact = raw.replace(/\s+/g, '').replace(/\.0+$/, ''); const digits = compact.replace(/\D+/g, ''); return [raw, digits ? digits.replace(/^0+(?=\d)/, '') : compact.toLowerCase()]; }));
      try { return buildPolygonStats({ ...config, now: new Date(workerData.now), polygon: workerData.polygon, includeMachines: workerData.includeMachines, nrpDisplayNumbers }); }
      catch (error) { return { error: error.message, status: error.status, city: config.city }; }
    });
  } else {
    result = {};
    const { buildTasksPolygonStats } = require('./tasksPolygonStats');
    for (const config of workerData.configs) {
      try { result[config.city] = buildTasksPolygonStats({ ...config, now: new Date(workerData.now) }); }
      catch (error) { result[config.city] = { error: error.message }; }
    }
  }
  parentPort.postMessage({ result });
} catch (error) { parentPort.postMessage({ error: error.message }); }
