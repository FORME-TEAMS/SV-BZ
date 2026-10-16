const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const cache = new Map();
async function readJson(file, fallback) {
  let stat; try { stat = await fs.stat(file); } catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
  const key = stat.ino + ':' + stat.mtimeMs + ':' + stat.ctimeMs + ':' + stat.size, old = cache.get(file);
  if (old?.key === key) return structuredClone(old.value);
  const value = JSON.parse(await fs.readFile(file, 'utf8'));
  cache.set(file, { key, value }); if (cache.size > 64) cache.delete(cache.keys().next().value);
  return structuredClone(value);
}
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true }); const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    const output = await fs.open(temporary, 'wx', 0o600);
    try { await output.writeFile(JSON.stringify(value, null, 2) + '\n'); await output.sync(); } finally { await output.close(); }
    await fs.rename(temporary, file); cache.delete(file);
  } finally { await fs.rm(temporary, { force: true }); }
}
module.exports = { readJson, writeJson };
