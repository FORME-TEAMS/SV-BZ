const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { pickLatestVendingsFile, vendingsSourceDir } = require('./vendingsFileService');
const { installPreparedVendingsIndex, hasVendingsSourceIndex } = require('./vendingsIndexService');
const ready = new Map(), flights = new Map();
let builds = 0;
function vendingSourceVersion(dataDir) {
  const source = pickLatestVendingsFile(dataDir);
  if (!source) return null;
  const stat = fs.statSync(source.fullPath);
  const version = crypto.createHash('sha256')
    .update(JSON.stringify([1, path.resolve(source.fullPath), stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs]))
    .digest('hex');
  return { ...source, size: stat.size, version };
}
function runWorker(data) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'vendingsPrepareWorker.js'), { workerData: data });
    worker.once('message', result => result.error ? reject(new Error(result.error)) : resolve(result));
    worker.once('error', reject);
    worker.once('exit', code => { if (code !== 0) reject(new Error('Не удалось подготовить vending')); });
  });
}
function cacheFileFor(dataDir, version) {
  return path.join(vendingsSourceDir(dataDir), '.vending-cache', version + '.json');
}
async function ensurePreparedVendings(dataDir) {
  const source = vendingSourceVersion(dataDir);
  if (!source) return { ready: true, version: '', rows: 0, cacheHit: false };
  const key = path.resolve(source.fullPath);
  if (ready.get(key)?.version === source.version && hasVendingsSourceIndex(source.fullPath)) return { ...ready.get(key), cacheHit: true };
  if (flights.has(source.version)) return flights.get(source.version);
  const promise = (async () => {
    builds++;
    const result = await runWorker({ filePath: source.fullPath, cacheFile: cacheFileFor(dataDir, source.version), version: source.version });
    if (vendingSourceVersion(dataDir)?.version !== source.version) return ensurePreparedVendings(dataDir);
    installPreparedVendingsIndex(source.fullPath, result.payload);
    const info = { ready: true, version: source.version, rows: result.payload.rows.length, vendingsFile: source.name, cacheHit: result.cacheHit };
    ready.set(key, info);
    while (ready.size > 8) ready.delete(ready.keys().next().value);
    return info;
  })();
  flights.set(source.version, promise);
  try { return await promise; } finally { flights.delete(source.version); }
}
function validatePrepared(payload) {
  if (!payload.metadata.hasFranchiseeIdColumn || !payload.rows.some(row => row.displayNumber && /^[a-f\d-]{36}$/i.test(row.franchiseeId) && row.status)) {
    const error = new Error('CSV должен содержать display_number, franchisee_id, status и строки аппаратов.');
    error.status = 400; throw error;
  }
  if (!payload.rows.some(row => Number.isFinite(row.lat) && Math.abs(row.lat) <= 90 && Number.isFinite(row.lon) && Math.abs(row.lon) <= 180)) {
    const error = new Error('В CSV не найдены координаты latitude/longitude аппаратов.');
    error.status = 400; throw error;
  }
}
async function prepareUpload(filePath) {
  const result = await runWorker({ filePath });
  validatePrepared(result.payload);
  return result.payload;
}
async function adoptPreparedUpload(dataDir, payload) {
  const source = vendingSourceVersion(dataDir);
  payload.version = source.version;
  installPreparedVendingsIndex(source.fullPath, payload);
  const info = { ready: true, version: source.version, rows: payload.rows.length, vendingsFile: source.name, cacheHit: false };
  ready.set(path.resolve(source.fullPath), info);
  try {
    await runWorker({ mode: 'persist', payload, cacheFile: cacheFileFor(dataDir, source.version) });
    const files = await fs.promises.readdir(path.dirname(cacheFileFor(dataDir, source.version)));
    for (const file of files) if (/^[a-f\d]{64}\.json$/.test(file) && file !== source.version + '.json') {
      await fs.promises.rm(path.join(path.dirname(cacheFileFor(dataDir, source.version)), file), { force: true });
    }
  } catch (_) { /* a read-only cache must not undo a successful replacement */ }
  return info;
}
module.exports = { ensurePreparedVendings, vendingSourceVersion, prepareUpload, adoptPreparedUpload, diagnostics: () => ({ builds, inFlight: flights.size }) };
