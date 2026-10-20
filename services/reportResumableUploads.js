const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const CHUNK_BYTES = 256 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const TTL_MS = 24 * 60 * 60 * 1000;
const TOKEN = /^[a-f0-9]{48}$/;
const KEY = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif']);
const TYPES = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/x-png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence', 'application/octet-stream', 'binary/octet-stream']);
const FIELDS = new Set(['photos', 'surveyEntrancePhoto', 'surveyStationPhoto', 'surveyCompetitorPhoto']);
const fail = (status, message) => Object.assign(new Error(message), { status });
function createUploadStore({ root, maxReservedBytes = 2 * 1024 ** 3, now = Date.now } = {}) {
  root = root || path.join(process.cwd(), 'data/.report-form-upload');
  const file = (token, ext) => path.join(root, token + ext);
  function valid(token) { if (!TOKEN.test(token || '')) throw fail(400, 'Некорректная загрузка'); }
  async function locked(name, task) {
    await fs.mkdir(root, { recursive: true });
    const lock = file(name, '.lock');
    try { await fs.mkdir(lock); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const stat = await fs.stat(lock).catch(() => null);
      if (stat && now() - stat.mtimeMs > 120000) { await fs.rm(lock, { recursive: true, force: true }); throw fail(409, 'Повторите запрос загрузки'); }
      throw fail(409, 'Загрузка обрабатывается, повторите запрос');
    }
    const owner = crypto.randomBytes(12).toString('hex');
    await fs.writeFile(path.join(lock, 'owner'), owner);
    const heartbeat = setInterval(() => { void fs.readFile(path.join(lock, 'owner'), 'utf8').then(value => value === owner && fs.utimes(lock, new Date(), new Date())).catch(() => {}); }, 30000); heartbeat.unref();
    try { return await task(); } finally {
      clearInterval(heartbeat);
      if (await fs.readFile(path.join(lock, 'owner'), 'utf8').catch(() => '') === owner) await fs.rm(lock, { recursive: true, force: true });
    }
  }
  function validMeta(meta) { return meta && KEY.test(meta.requestKey || '') && Number.isSafeInteger(meta.size) && meta.size >= 1 && meta.size <= MAX_FILE_BYTES && Number.isFinite(meta.expiresAt) && EXTENSIONS.has(meta.ext); }
  async function metadata(token) {
    valid(token);
    let meta; try { meta = JSON.parse(await fs.readFile(file(token, '.json'), 'utf8')); }
    catch (error) {
      if (error instanceof SyntaxError) { await remove(token).catch(() => {}); throw fail(410, 'Сохранённая загрузка повреждена. Фото будет загружено заново.'); }
      if (error.code === 'ENOENT') throw fail(410, 'Срок хранения загрузки истёк'); throw error;
    }
    if (!validMeta(meta)) {
      await remove(token).catch(() => {}); throw fail(410, 'Сохранённая загрузка повреждена. Фото будет загружено заново.');
    }
    if (meta.expiresAt <= now()) throw fail(410, 'Срок хранения загрузки истёк');
    return meta;
  }
  async function remove(token) { valid(token); await Promise.all(['.json', '.part'].map(ext => fs.rm(file(token, ext), { force: true }))); }
  async function clean() { return locked('quota', async () => {
    const names = await fs.readdir(root).catch(() => []);
    for (const name of names.filter(name => TOKEN.test(name.replace(/\.json$/, '')) && name.endsWith('.json'))) {
      const token = name.slice(0, -5);
      try { await locked(token, async () => { let meta; try { meta = JSON.parse(await fs.readFile(file(token, '.json'), 'utf8')); } catch (error) { if (!(error instanceof SyntaxError)) throw error; } if (!validMeta(meta) || meta.expiresAt <= now()) await remove(token); }); }
      catch (error) { if (![409, 410].includes(error.status) && error.code !== 'ENOENT') console.error('Upload cleanup:', error.message); }
    }
    for (const name of names.filter(name => name.endsWith('.part') && TOKEN.test(name.slice(0, -5)))) {
      const token = name.slice(0, -5);
      const info = await fs.stat(file(token, '.part')).catch(() => null);
      if (info && now() - info.mtimeMs > TTL_MS && !names.includes(token + '.json')) await locked(token, () => remove(token)).catch(() => {});
    }
  }); }
  async function create(input) {
    const name = path.basename(String(input.name || '')).slice(0, 180), ext = path.extname(name).toLowerCase();
    const size = Number(input.size), type = String(input.type || '').slice(0, 80), key = String(input.requestKey || '').toLowerCase();
    if (!KEY.test(key) || !EXTENSIONS.has(ext) || !Number.isSafeInteger(size) || size < 1 || size > MAX_FILE_BYTES || (type && !TYPES.has(type))) throw fail(400, 'Некорректное фото или размер загрузки');
    return locked('quota', async () => {
      const names = (await fs.readdir(root)).filter(name => name.endsWith('.json'));
      let reserved = 0, active = 0;
      for (const entry of names) {
        const token = entry.slice(0, -5);
        if (!TOKEN.test(token)) continue;
        let value;
        try { value = JSON.parse(await fs.readFile(path.join(root, entry), 'utf8')); }
        catch (error) {
          if (error.code === 'ENOENT') continue;
          if (!(error instanceof SyntaxError)) throw error;
          await locked(token, () => remove(token)); continue;
        }
        if (!validMeta(value)) { await locked(token, () => remove(token)); continue; }
        const part = await fs.stat(file(token, '.part')).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
        if (!part || part.size > value.size) { await locked(token, () => remove(token)); continue; }
        if (value.expiresAt > now()) { reserved += value.size; active++; }
        else await locked(token, () => remove(token)).catch(error => { if (error.status !== 409) throw error; });
      }
      if (active >= 2048 || reserved + size > maxReservedBytes) throw Object.assign(fail(503, 'Временная очередь фото заполнена. Переключаемся на отправку целиком.'), { code:'UPLOAD_CAPACITY_FULL' });
      let space = null;
      if (typeof fs.statfs === 'function') {
        try { space = await fs.statfs(root); }
        catch (error) { if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) throw error; }
      }
      if (space && space.bavail * space.bsize < size + 128 * 1024 * 1024) throw fail(503, 'Недостаточно места для загрузки. Повторите позже.');
      const token = crypto.randomBytes(24).toString('hex');
      const meta = { name, ext, type, size, requestKey: key, expiresAt: now() + TTL_MS };
      try {
        const handle = await fs.open(file(token, '.part'), 'wx');
        try { await handle.sync(); } finally { await handle.close(); }
        const output = await fs.open(file(token, '.json'), 'wx'); try { await output.writeFile(JSON.stringify(meta)); await output.sync(); } finally { await output.close(); }
      } catch (error) { await remove(token); throw error; }
      return { token, offset: 0, size, chunkBytes: CHUNK_BYTES, expiresAt: meta.expiresAt };
    });
  }
  async function existingPart(token, task) {
    try { return await task(); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await remove(token).catch(() => {});
      throw fail(410, 'Часть сохранённого фото отсутствует. Фото будет загружено заново.');
    }
  }
  async function status(token) { valid(token); return locked(token, async () => {
    const meta = await metadata(token);
    return existingPart(token, async () => {
      const handle = await fs.open(file(token, '.part'), 'r+');
      try { await handle.sync(); const stat = await handle.stat(); return { token, offset: stat.size, size: meta.size, expiresAt: meta.expiresAt, chunkBytes: CHUNK_BYTES }; }
      finally { await handle.close(); }
    });
  }); }

  async function append(token, offset, bytes) {
    valid(token);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > CHUNK_BYTES) throw fail(400, 'Некорректная часть фото');
    return locked(token, async () => {
      const meta = await metadata(token), current = (await existingPart(token, () => fs.stat(file(token, '.part')))).size;
      if (offset + bytes.length > meta.size) throw fail(400, 'Фото превышает объявленный размер');
      if (offset < current && offset + bytes.length <= current) {
        const handle = await fs.open(file(token, '.part'), 'r'); const existing = Buffer.alloc(bytes.length);
        try { await handle.read(existing, 0, existing.length, offset); } finally { await handle.close(); }
        if (existing.equals(bytes)) return { offset: current, size: meta.size };
      }
      if (offset !== current) throw Object.assign(fail(409, 'Продолжите загрузку с подтверждённого места'), { offset: current });
      const handle = await fs.open(file(token, '.part'), 'a');
      try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
      return { offset: (await fs.stat(file(token, '.part'))).size, size: meta.size };
    });
  }
  async function materialize(key, refs, destination) {
    if (!KEY.test(String(key || '')) || !Array.isArray(refs) || refs.length > 8) throw fail(400, 'Некорректные фотографии отчёта');
    const counts = {}, tokens = new Set(), files = [];
    try {
      for (const ref of refs) {
        if (!ref || !FIELDS.has(ref.fieldname) || tokens.has(ref.token)) throw fail(400, 'Некорректный набор фотографий');
        tokens.add(ref.token); counts[ref.fieldname] = (counts[ref.fieldname] || 0) + 1;
        if (counts[ref.fieldname] > (ref.fieldname === 'photos' ? 5 : 1)) throw fail(400, 'Слишком много фотографий');
        valid(ref.token);
        await locked(ref.token, async () => {
          const meta = await metadata(ref.token), stat = await existingPart(ref.token, () => fs.stat(file(ref.token, '.part')));
          if (meta.requestKey !== key) throw fail(403, 'Фото относится к другой отправке');
          if (stat.size !== meta.size) throw fail(409, 'Фотография ещё не загружена полностью');
          await fs.mkdir(destination, { recursive: true });
          const output = path.join(destination, crypto.randomBytes(24).toString('hex') + meta.ext);
          try { await fs.copyFile(file(ref.token, '.part'), output); } catch (error) { await fs.rm(output, { force: true }); throw error; }
          files.push({ fieldname: ref.fieldname, originalname: meta.name, mimetype: meta.type, size: meta.size, path: output, filename: path.basename(output) });
        });
      }
      return files;
    } catch (error) { await Promise.all(files.map(file => fs.rm(file.path, { force: true }))); throw error; }
  }
  async function discard(refs = [], key) { for (const ref of refs) if (TOKEN.test(ref.token || '')) await locked(ref.token, async () => { const meta = await metadata(ref.token); if (meta.requestKey === key) await remove(ref.token); }).catch(() => {}); }
  return { create, status, append, materialize, discard, clean };
}
function startUploadCleanup() {
  const store = createUploadStore(); void store.clean().catch(error => console.error('Upload cleanup:', error.message));
  const timer = setInterval(() => { void store.clean().catch(error => console.error('Upload cleanup:', error.message)); }, 3600000); timer.unref(); return timer;
}
module.exports = { createUploadStore, startUploadCleanup, CHUNK_BYTES, MAX_FILE_BYTES, TTL_MS };
