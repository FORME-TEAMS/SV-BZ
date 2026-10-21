const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { BASE_VENDINGS_FILE } = require('../services/vendingsFileService');
const { vendingSourceVersion } = require('../services/vendingsPreparedService');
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
function rateLimit(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown', now = Date.now();
  let rate = uploadRates.get(ip);
  if (!rate || rate.resetAt <= now) { rate = { count: 0, resetAt: now + 600000 }; uploadRates.set(ip, rate); }
  if (++rate.count > 20) return res.set('Retry-After', '600').status(429).json({ error: 'Слишком много загрузок. Повторите позже.' });
  next();
}
const imports = require('../services/vendingImportService');
function receive(preview) {
  return (req, res) => {
    if (replacing) return res.status(409).json({ error: 'Другой файл уже обрабатывается. Повторите позже.' });
    const job = Symbol('vending-upload'); replacing = job;
    upload.single('file')(req, res, async failure => {
      let result, problem;
      try {
        if (failure) throw Object.assign(failure, { status: failure.code === 'LIMIT_FILE_SIZE' ? 413 : 400 });
        if (!req.file) throw Object.assign(new Error('Прикрепите CSV.'), { status: 400 });
        result = preview ? await imports.previewFile(directory(req), req.file.path) : await imports.replaceFile(directory(req), req.file.path);
      } catch (error) { problem = error; }
      finally {
        if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(error => console.error('Vending temporary cleanup:', error.code));
        if (replacing === job) replacing = null;
      }
      if (res.destroyed) return;
      if (problem) return res.status(problem.status || 500).json({ error: problem.status ? problem.message : 'Не удалось обработать файл. Повторите загрузку.' });
      return res.set('Cache-Control', 'no-store').json(preview ? { success: true, preview: result } : { success: true, file: BASE_VENDINGS_FILE, ...result });
    });
  };
}
router.post('/upload', rateLimit, receive(false));
router.post('/preview', rateLimit, receive(true));
router.get('/history', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ items: await imports.listBackups(directory(req)), version: vendingSourceVersion(directory(req))?.version || '' }); }
  catch (_) { res.status(500).json({ error: 'Не удалось прочитать резервные версии.' }); }
});
router.get('/confirmation/:token', async(req,res)=>{try{res.set('Cache-Control','no-store').json(await imports.confirmation(directory(req),req.params.token));}catch(error){res.status(error.status||503).json({error:error.status?error.message:'Не удалось проверить содержимое активного файла.',code:error.code,requestId:req.requestId});}});
router.post('/commit', rateLimit, express.json({ limit: '16kb' }), async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ success: true, ...await imports.commitPreview(directory(req), req.body?.token) }); }
  catch (error) { console.error('Vending commit:',JSON.stringify({requestId:req.requestId,code:error.code,syscall:error.syscall}));res.status(error.status || 500).json({ error: error.status ? error.message : 'Сервер не подтвердил замену файла.',code:error.code,requestId:req.requestId }); }
});
router.post('/rollback', rateLimit, express.json({ limit: '16kb' }), async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ success: true, ...await imports.rollback(directory(req), req.body?.token, req.body?.version) }); }
  catch (error) { res.status(error.status || 500).json({ error: error.status ? error.message : 'Не удалось восстановить файл.' }); }
});
module.exports = router;
