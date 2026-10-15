const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { BASE_VENDINGS_FILE } = require('../services/vendingsFileService');
const { vendingSourceVersion, prepareUpload, adoptPreparedUpload } = require('../services/vendingsPreparedService');
const router = express.Router();
let replacing = null;
const uploadRates = new (require('../services/boundedRateMap').BoundedRateMap)();
const directory = req => req.app.locals.vendingsDataDir || req.app.locals.polygonStatsDataDir || path.join(process.cwd(), 'data');
const upload = multer({
  storage: multer.diskStorage({
    destination(req, _file, callback) { fs.mkdir(directory(req), { recursive: true }, error => callback(error, directory(req))); },
    filename(_req, _file, callback) { callback(null, '.vending-upload-' + crypto.randomUUID() + '.csv'); }
  }),
  limits: { fileSize: 120 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter(_req, file, callback) {
    if (!/\.csv$/i.test(file.originalname || '')) return callback(new Error('Выберите файл CSV.'));
    callback(null, true);
  }
});
router.get('/status', (req, res) => {
  try {
    const source = vendingSourceVersion(directory(req));
    res.set('Cache-Control', 'no-store').json({
      available: Boolean(source), file: source?.name || BASE_VENDINGS_FILE,
      version: source?.version || '', bytes: source?.size || 0,
      updatedAt: source ? new Date(source.mtimeMs).toISOString() : null
    });
  } catch (_) { res.status(500).json({ error: 'Не удалось проверить файл.' }); }
});
router.post('/upload', async (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown', now = Date.now();
  let rate = uploadRates.get(ip);
  if (!rate || rate.resetAt <= now) { rate = { count: 0, resetAt: now + 600000 }; uploadRates.set(ip, rate); }
  if (++rate.count > 10) return res.set('Retry-After', '600').status(429).json({ error: 'Слишком много загрузок. Повторите позже.' });
  if (replacing) return res.status(409).json({ error: 'Другой файл уже загружается. Дождитесь завершения и повторите.' });
  const job = Symbol('vending-upload');
  replacing = job;
  let release;
  try {
    release = await require('../services/fileLease').acquireFileLease(path.join(directory(req), '.vending-upload.lock'));
    if (fs.promises.statfs) {
      const disk = await fs.promises.statfs(directory(req));
      if (disk.bavail * disk.bsize < 250 * 1024 * 1024) throw Object.assign(new Error('Недостаточно свободного места для загрузки'), { status: 507 });
    }
  } catch (error) { if (release) await release(); replacing = null; return res.status(error.status || 500).json({ error: error.message }); }
  let processing = false;
  req.once('aborted', () => { if (!processing) { if (replacing === job) replacing = null; void release(); } });
  const respond = async (status, data) => { if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(() => {}); await release(); if (replacing === job) replacing = null; return res.set('Cache-Control', 'no-store').status(status).json(data); };
  upload.single('file')(req, res, async error => {
    try {
      processing = true;
      if (error) return await respond(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, { error: error.code === 'LIMIT_FILE_SIZE' ? 'Файл превышает 120 МБ.' : error.message });
      if (!req.file) return await respond(400, { error: 'Прикрепите CSV.' });
      const payload = await prepareUpload(req.file.path);
      if (req.aborted || res.destroyed) return;
      await fs.promises.rename(req.file.path, path.join(directory(req), BASE_VENDINGS_FILE));
      const prepared = await adoptPreparedUpload(directory(req), payload);
      const journal = path.join(directory(req), '.vending-upload-history.jsonl');
      try {
        if ((await fs.promises.stat(journal).catch(() => null))?.size > 1024 * 1024) await fs.promises.rename(journal, journal + '.previous');
        await fs.promises.appendFile(journal, JSON.stringify({ at: new Date().toISOString(), version: prepared.version, rows: prepared.rows, bytes: req.file.size }) + '\n');
      } catch (error) { console.error('Vending upload journal:', error.code); }
      await respond(200, { success: true, file: BASE_VENDINGS_FILE, rows: prepared.rows, version: prepared.version, ready: true });
    } catch (failure) {
      await respond(failure.status || 500, { error: failure.status === 400 ? failure.message : 'Не удалось заменить файл. Проверьте CSV и повторите загрузку.' });
    } finally {
      if (replacing === job) replacing = null;
      await release();
      if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(() => {});
    }
  });
});
module.exports = router;
