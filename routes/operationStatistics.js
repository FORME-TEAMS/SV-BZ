const express = require('express');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const imports = require('../services/operationImportService');
const stats = require('../services/operationStatisticsService');
const { canManageUsers, canAccessModule } = require('../services/authService');
const { logStructured } = require('../services/observability');
const router = express.Router();
router.use((req,res,next) => {
  res.set('Cache-Control','no-store');
  if (!req.authUser) return res.status(401).json({error:'Требуется авторизация'});
  if (!canAccessModule(req.authUser,'operationStats')) return res.status(403).json({error:'Нет доступа к статистике операций'});
  next();
});
const upload = multer({ storage: multer.diskStorage({
  destination(_req, _file, callback) { fs.mkdir(imports.importDirectory(), { recursive: true, mode: 0o700 }).then(() => callback(null, imports.importDirectory()), callback); },
  filename(_req, _file, callback) { callback(null, crypto.randomUUID() + '.csv'); }
}), limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 2 }, fileFilter(_req,file,callback) {
  if (!/\.(csv|tsv)$/i.test(file.originalname)) return callback(Object.assign(new Error('Нужен CSV или TSV. Сохраните Excel в формате CSV.'), { status: 400 }));
  callback(null,true);
} });
function errorResponse(error, req, res) {
  logStructured('warn','operation_statistics_error',{ requestId: req.requestId, code: error.code || 'OPERATION_ERROR' });
  const missing = ['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(error.code);
  const storage = ['EACCES','EPERM','EROFS','ENOSPC','EDQUOT'].includes(error.code);
  const message = storage ? 'Сервер не может сохранить файл: проверьте свободное место и права на папку data/.operation-imports.' : missing ? 'Схема базы не обновлена. Примените миграцию 026_operation_statistics.sql.' : error.status ? error.message : 'Не удалось выполнить запрос к базе. Повторите позже.';
  return res.status(error.status || 503).json({ error: message, code: missing ? 'IMPORT_SCHEMA_NOT_READY' : storage ? 'IMPORT_STORAGE_UNAVAILABLE' : error.code || 'OPERATION_ERROR', requestId: req.requestId });
}
function admin(req,res,next) { if (!canManageUsers(req.authUser)) return res.status(403).json({ error: 'Загружать операции и просматривать историю импорта может администратор.' }); next(); }
router.get('/options', async(req,res) => { try { res.json(await stats.options(req.authUser)); } catch(error) { errorResponse(error,req,res); } });
router.get('/statistics', async(req,res) => { try { res.json(await stats.statistics(req.query,req.authUser)); } catch(error) { errorResponse(error,req,res); } });
router.get('/imports', admin, async(_req,res) => { try { res.json({ items: await imports.jobs() }); } catch(error) { errorResponse(error,_req,res); } });
router.get('/imports/by-request/:key', admin, async(req,res) => { try { res.json(await imports.byRequest(req.params.key)); } catch(error) { errorResponse(error,req,res); } });
router.get('/imports/readiness', admin, async(req,res) => { res.set('Cache-Control','no-store'); try { res.json(await imports.readiness()); } catch(error) { errorResponse(error,req,res); } });
router.get('/imports/:id', admin, async(req,res) => { try { res.json(await imports.jobs(req.params.id)); } catch(error) { errorResponse(error,req,res); } });
router.post('/imports', admin, async(req,res) => {
  try { await imports.database(); } catch(error) { return errorResponse(error,req,res); }
  upload.single('file')(req,res,async error => {
    let retained = false, removeFile = true;
    try {
      if (error) throw Object.assign(error, { status: error.code === 'LIMIT_FILE_SIZE' ? 413 : error.status || 400, message: error.code === 'LIMIT_FILE_SIZE' ? 'Размер файла не должен превышать 50 МБ.' : error.message });
      if (!req.file) throw Object.assign(new Error('Выберите файл операций'), { status: 400 });
      const file = await fs.open(req.file.path,'r'); try { await file.sync(); } finally { await file.close(); }
      const directory = await fs.open(imports.importDirectory(),'r'); try { await directory.sync(); } finally { await directory.close(); }
      const result = await imports.enqueue(req.file,String(req.body.requestKey || ''),req.authUser);
      retained = result.retained;
      imports.kickImportWorker();
      res.status(result.job.state === 'done' ? 200 : 202).json(result.job);
    } catch(error) { if (!error.status || error.status >= 500) removeFile = false; errorResponse(error,req,res); }
    finally { if (!retained && removeFile && req.file) await imports.removeUnreferenced(req.file.path); }
  });
});
module.exports = router;
