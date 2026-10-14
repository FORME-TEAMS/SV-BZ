const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { buildVendingsIndexFromFile } = require('./vendingsIndexService');

function persist(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  try { fs.writeFileSync(temporary, JSON.stringify(payload)); fs.renameSync(temporary, file); }
  finally { fs.rmSync(temporary, { force: true }); }
}
try {
  if (workerData.mode === 'persist') {
    persist(workerData.cacheFile, workerData.payload);
    parentPort.postMessage({ saved: true });
  } else {
    let payload, cacheHit = false;
    if (workerData.cacheFile) {
      try {
        payload = JSON.parse(fs.readFileSync(workerData.cacheFile, 'utf8'));
        if (payload.schema !== 1 || payload.version !== workerData.version || !Array.isArray(payload.rows)) payload = null;
        else cacheHit = true;
      } catch (_) {}
    }
    if (!payload) {
      const index = buildVendingsIndexFromFile(workerData.filePath);
      payload = { schema: 1, version: workerData.version, rows: index.rows, metadata: index.metadata };
      if (workerData.cacheFile) {
        try { persist(workerData.cacheFile, payload); } catch (_) { /* memory index still usable */ }
      }
    }
    parentPort.postMessage({ payload, cacheHit });
  }
} catch (error) {
  parentPort.postMessage({ error: error.message });
}
