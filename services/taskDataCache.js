const fs = require('fs');
const path = require('path');
const { runBackground } = require('./backgroundQueue');
const cache = new Map(), flights = new Map();
function version(file) {
  try { const stat = fs.statSync(file); return [path.resolve(file), stat.size, stat.mtimeMs, stat.ctimeMs]; }
  catch (error) { if (error.code === 'ENOENT') return [file, 'missing']; throw error; }
}
async function cached(key, data) {
  if (cache.has(key)) return cache.get(key);
  if (flights.has(key)) return flights.get(key);
  const flight = runBackground(path.join(__dirname, 'taskDataWorker.js'), data).then(result => {
    if (data.mode === 'polygon' && data.includeMachines) return result;
    cache.set(key, result); while (cache.size > 8) cache.delete(cache.keys().next().value); return result;
  });
  flights.set(key, flight);
  try { return await flight; } finally { flights.delete(key); }
}
function parsedTasks(module, file, now) {
  return cached(JSON.stringify(['parse', module, version(file), Math.floor(+now / 60000)]), { mode: 'parse', module, file, now: +now });
}
function statsVersions(configs) {
  const { taskCsvPath } = require('./tasksPolygonStats');
  const versions = configs.map(config => {
    const task = taskCsvPath(config.dataDir);
    const directory = config.polygonsDir;
    const polygons = fs.existsSync(directory) ? fs.readdirSync(directory).filter(file => file.endsWith('.geojson')).map(file => version(path.join(directory, file))) : [];
    return [config.city, version(task), polygons, require('./vendingsPreparedService').vendingSourceVersion(config.dataDir)?.version];
  });
  return versions;
}
function taskStatsBatch(configs, now = new Date()) {
  return cached(JSON.stringify(['stats', statsVersions(configs), Math.floor(+now / 60000)]), { mode: 'stats', configs, now: +now });
}
function polygonStatsBatch(configs, { now = new Date(), polygon = '', includeMachines = false, nrp = [] } = {}) {
  const numbers = nrp.map(row => [row.city || '', row.displayNumber]).sort((a, b) => String(a).localeCompare(String(b)));
  return cached(JSON.stringify(['polygon', statsVersions(configs), Math.floor(+now / 60000), polygon, includeMachines, numbers]), { mode: 'polygon', configs, now: +now, polygon, includeMachines, nrp: numbers });
}

module.exports = { parsedTasks, taskStatsBatch, polygonStatsBatch };
