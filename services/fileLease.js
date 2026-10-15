const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
async function acquireFileLease(directory) {
  await fs.mkdir(path.dirname(directory), { recursive: true });
  try { await fs.mkdir(directory); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const stat = await fs.stat(directory).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > 10 * 60 * 1000) {
      const stale = directory + '.stale-' + randomUUID();
      try { await fs.rename(directory, stale); await fs.rm(stale, { recursive: true, force: true }); }
      catch (failure) { if (failure.code !== 'ENOENT') throw failure; }
      return acquireFileLease(directory);
    }
    throw Object.assign(new Error('Другой файл уже загружается. Повторите позже.'), { status: 409 });
  }
  const token = randomUUID(), owner = path.join(directory, 'owner');
  await fs.writeFile(owner, token);
  const heartbeat = setInterval(() => { const now = new Date(); void fs.utimes(directory, now, now).catch(() => {}); }, 10000);
  heartbeat.unref();
  let releasing;
  return () => {
    if (!releasing) releasing = (async () => {
      clearInterval(heartbeat);
      if (await fs.readFile(owner, 'utf8').catch(() => '') === token) await fs.rm(directory, { recursive: true, force: true });
    })();
    return releasing;
  };
}
module.exports = { acquireFileLease };
