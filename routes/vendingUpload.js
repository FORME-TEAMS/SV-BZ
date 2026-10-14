const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { BASE_VENDINGS_FILE } = require('../services/vendingsFileService');
const { vendingSourceVersion, prepareUpload, adoptPreparedUpload } = require('../services/vendingsPreparedService');
const router = express.Router();
let replacing = null;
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
router.post('/upload', (req, res) => {
  if (replacing) return res.status(409).json({ error: 'Другой файл уже загружается. Дождитесь завершения и повторите.' });
  const job = Symbol('vending-upload');
  replacing = job;
  req.once('aborted', () => { if (replacing === job) replacing = null; });
  upload.single('file')(req, res, async error => {
    try {
      if (error) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.code === 'LIMIT_FILE_SIZE' ? 'Файл превышает 120 МБ.' : error.message });
      if (!req.file) return res.status(400).json({ error: 'Прикрепите CSV.' });
      const payload = await prepareUpload(req.file.path);
      if (req.aborted || res.destroyed) return;
      await fs.promises.rename(req.file.path, path.join(directory(req), BASE_VENDINGS_FILE));
      const prepared = await adoptPreparedUpload(directory(req), payload);
      res.set('Cache-Control', 'no-store').json({ success: true, file: BASE_VENDINGS_FILE, rows: prepared.rows, version: prepared.version, ready: true });
    } catch (failure) {
      res.status(failure.status || 500).json({ error: failure.status === 400 ? failure.message : 'Не удалось заменить файл. Проверьте CSV и повторите загрузку.' });
    } finally {
      if (replacing === job) replacing = null;
      if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(() => {});
    }
  });
});
module.exports = router;
