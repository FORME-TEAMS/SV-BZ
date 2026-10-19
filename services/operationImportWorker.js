const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const crypto = require('crypto');
const { parseOperations, stationKey } = require('./operationImportFormat');
try {
  const source = fs.readFileSync(workerData.file);
  if (crypto.createHash('sha256').update(source).digest('hex') !== workerData.checksum) throw Object.assign(new Error('Файл загрузки изменился. Загрузите его заново.'),{status:400});
  const stations = new Map(), conflicts = new Set();
  let vendingSource = null;
  const vending = require('./vendingsFileService').pickLatestVendingsFile(workerData.dataDir);
  if (vending) {
    try {
      const parsed = require('./csvService').parseCsvFile(vending.fullPath), names = parsed.headers.map(name => name.trim().toLowerCase()), display = names.indexOf('display_number'), id = names.indexOf('id'), franchise = names.indexOf('franchisee_id');
      if (franchise >= 0) for (const row of parsed.rows) {
        const owner = row.values[franchise]; if (!/^[a-f0-9-]{36}$/i.test(owner)) continue;
        for (const value of [row.values[display], row.values[id]]) {
          const key = stationKey(value); if (!key) continue;
          if (stations.has(key) && stations.get(key) !== owner) conflicts.add(key); else stations.set(key, owner);
        }
      }
      vendingSource = { name: vending.name, mtimeMs: vending.mtimeMs };
    } catch (_) { vendingSource = { error: 'Справочник vending не прочитан; франшизы не определены' }; }
  }
  for (const key of conflicts) stations.delete(key);
  const { rows, summary } = parseOperations(source, station => stations.get(stationKey(station)));
  const temporary = workerData.output + '.tmp';
  const handle = fs.openSync(temporary, 'w', 0o600);
  try { for (const row of rows) fs.writeSync(handle, JSON.stringify(row) + '\n'); fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
  fs.renameSync(temporary, workerData.output);
  parentPort.postMessage({ result: { ...summary, vendingSource } });
} catch (error) { parentPort.postMessage({ error: error.status === 400 ? error.message : 'Не удалось подготовить файл. Проверьте доступность временного каталога и повторите загрузку.', status: error.status || 500 }); }
