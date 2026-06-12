const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { buildCsv } = require('../services/csvService');
const { timeAsyncOperation, recordCityScopeDenied } = require('../services/observability');
const { logAudit } = require('../services/auditService');
const reportFormDb = require('../services/reportFormDb');
const { canAccessCity, cityScopeForQuery, filterRowsByUserCity } = require('../services/authService');
const { DEFAULT_CITY_SCOPE, normalizeCityName } = require('../services/cityDirectory');

const router = express.Router();
const dataDir = path.join(process.cwd(), 'data');
const uploadsDir = path.join(process.cwd(), 'uploads', 'report-form');
const submissionsPath = path.join(dataDir, 'report_form_submissions.json');
const MAX_REPORT_PHOTOS = 5;
const MAX_REPORT_PHOTO_SIZE = 10 * 1024 * 1024;
const REPORT_FORM_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const REPORT_FORM_RATE_LIMIT_MAX = 10;
const ALLOWED_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif']);
const submitRateBuckets = new Map();
const SUBMISSION_STATUSES = reportFormDb.SUBMISSION_STATUSES || ['new', 'in_progress', 'done', 'rejected'];

const legacyConfigPath = path.join(dataDir, 'report_form_config.json');

function normalizeReportFormCity(city) {
  return normalizeCityName(city) || DEFAULT_CITY_SCOPE[0];
}

function normalizeSubmissionStatus(value) {
  return SUBMISSION_STATUSES.includes(String(value || '')) ? String(value) : 'new';
}

function statusLabel(status) {
  return ({ new: 'Новая', in_progress: 'В работе', done: 'Готово', rejected: 'Отклонена' })[normalizeSubmissionStatus(status)] || 'Новая';
}

function readStatusFilter(query = {}) {
  const raw = String(query.status || '').trim();
  if (!raw) return { status: '' };
  if (!SUBMISSION_STATUSES.includes(raw)) return { error: 'Некорректный статус заявки' };
  return { status: raw };
}

function auditUser(req) {
  return req.authUser?.login || req.authUser?.username || '';
}


async function denyReportCity(req, res, city, submissionId = '') {
  recordCityScopeDenied();
  await logAudit({ entityType: 'security', entityId: submissionId || 'report_form_city_scope', action: 'city_scope_denied', createdBy: auditUser(req), after: { module: 'report-form', city, submissionId } });
  return res.status(403).json({ error: 'Нет доступа к городу заявки' });
}

function normalizeConfig(config){
  const fioOptions = Array.isArray(config?.fioOptions) ? config.fioOptions.map((v)=>String(v||'').trim()).filter(Boolean) : [];
  const categoryOptions = Array.isArray(config?.categoryOptions) ? config.categoryOptions.map((v)=>String(v||'').trim()).filter(Boolean) : [];
  return {
    fioOptions: [...new Set(fioOptions)],
    categoryOptions: categoryOptions.length ? [...new Set(categoryOptions)] : ['NRP', 'Другое'],
  };
}
fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({ destination: (_r,_f,cb)=>cb(null,uploadsDir), filename: (_r,f,cb)=>cb(null, `${Date.now()}_${Math.random().toString(36).slice(2)}${path.extname(f.originalname||'')}`) }),
  limits: { fileSize: MAX_REPORT_PHOTO_SIZE, files: MAX_REPORT_PHOTOS },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!String(file.mimetype || '').startsWith('image/') || !ALLOWED_PHOTO_EXTENSIONS.has(ext)) {
      return cb(new Error('Можно загружать только изображения JPG, PNG, WEBP, GIF или HEIC'));
    }
    cb(null, true);
  }
});

function readJson(file, fallback){ try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return fallback; } }
function writeJson(file, value){ fs.mkdirSync(path.dirname(file), {recursive:true}); fs.writeFileSync(file, JSON.stringify(value,null,2)); }
function getSubmissions(){ return readJson(submissionsPath, []); }

function cleanupUploadedFiles(files = []) {
  files.forEach((file) => {
    if (!file?.path) return;
    fs.rm(file.path, { force: true }, () => {});
  });
}

function rateLimitKey(req) {
  return String(req.headers['x-forwarded-for'] || req.ip || req.socket?.remoteAddress || 'unknown').split(',')[0].trim() || 'unknown';
}

function publicSubmitRateLimit(req, res, next) {
  const now = Date.now();
  const key = rateLimitKey(req);
  const current = submitRateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    submitRateBuckets.set(key, { count: 1, resetAt: now + REPORT_FORM_RATE_LIMIT_WINDOW_MS });
    return next();
  }
  current.count += 1;
  if (current.count > REPORT_FORM_RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ error: 'Слишком много попыток отправки. Подождите несколько минут и попробуйте снова.' });
  }
  return next();
}


async function loadConfig() {
  if (await reportFormDb.isReady()) {
    return normalizeConfig(await reportFormDb.getConfig());
  }
  return normalizeConfig(readJson(legacyConfigPath, { fioOptions: [], categoryOptions: ['NRP', 'Другое'] }));
}

async function saveConfig(config) {
  const normalized = normalizeConfig(config);
  if (await reportFormDb.isReady()) {
    await reportFormDb.saveConfig(normalized);
    return;
  }
  writeJson(legacyConfigPath, normalized);
}

router.get('/public/report-form/config', async (_req,res)=>{
  try {
    res.json(await loadConfig());
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки конфигурации' });
  }
});
router.post('/public/report-form/submit', publicSubmitRateLimit, (req,res,next)=>{
  upload.array('photos',5)(req,res,(err)=>{
    if (err) {
      cleanupUploadedFiles(req.files || []);
      return res.status(400).json({ error: err.message || 'Ошибка загрузки файлов' });
    }
    return next();
  });
}, async (req,res)=>timeAsyncOperation('report_form.upload_submit', async () => {
  const { city = '', fio, machineNumber, category, description, online } = req.body || {};
  const normalizedCity = normalizeReportFormCity(city);
  const photos = (req.files || []).map(f => `/uploads/report-form/${path.basename(f.path)}`);
  if (!fio || !machineNumber || !category || !online) {
    cleanupUploadedFiles(req.files || []);
    return res.status(400).json({ error:'Заполните обязательные поля' });
  }
  if (!photos.length) return res.status(400).json({ error:'Минимум 1 фото обязательно' });
    const config = await loadConfig();
  const formListsSnapshot = {
    fioOptions: Array.isArray(config.fioOptions) ? config.fioOptions : [],
    categoryOptions: Array.isArray(config.categoryOptions) ? config.categoryOptions : [],
  };
  const createdAt = new Date().toISOString();

  if (await reportFormDb.isReady()) {
    await reportFormDb.insertSubmission({ city: normalizedCity, fio, machineNumber, category, description, online, photos, formListsSnapshot, createdAt, status: 'new' });
  } else {
    const rows = getSubmissions();
    rows.unshift({ id: Date.now(), city: normalizedCity, fio, machineNumber, category, description, online, photos, formListsSnapshot, status: 'new', createdAt });
    writeJson(submissionsPath, rows);
  }

  res.json({ success:true });
}, { requestId: req.requestId, files: (req.files || []).length, bytes: (req.files || []).reduce((sum, file) => sum + Number(file.size || 0), 0) }));

router.get('/report-form/statuses', (_req, res) => {
  res.json({ statuses: SUBMISSION_STATUSES.map((value) => ({ value, label: statusLabel(value) })) });
});

router.get('/report-form/submissions', async (req,res)=>{
  const q = String(req.query.q||'').toLowerCase().trim();
  const category = String(req.query.category||'').trim();
  const city = String(req.query.city || '').trim();
  const from = String(req.query.from||'').trim();
  const to = String(req.query.to||'').trim();
  const limit = Number(req.query.limit);
  const offset = Number(req.query.offset);
  const sortBy = String(req.query.sortBy || '').trim();
  const sortOrder = String(req.query.sortOrder || '').trim();
  const includeDeleted = String(req.query.includeDeleted || 'active').trim();
  const statusFilter = readStatusFilter(req.query);
  if (statusFilter.error) return res.status(400).json({ error: statusFilter.error });
  const { status } = statusFilter;

  if (city && !canAccessCity(req.authUser, normalizeReportFormCity(city))) return res.status(403).json({ error: 'Нет доступа к городу заявки' });
  const cityScope = cityScopeForQuery(req.authUser);
  let rows;
  if (await reportFormDb.isReady()) {
    rows = await reportFormDb.listSubmissions({ q, category, city, from, to, limit, offset, sortBy, sortOrder, includeDeleted, status, cityScope });
  } else {
    rows = filterRowsByUserCity(req.authUser, getSubmissions(), (row) => normalizeReportFormCity(row.city));
    if (city) rows = rows.filter(r => normalizeReportFormCity(r.city) === normalizeReportFormCity(city));
    if (category) rows = rows.filter(r => r.category === category);
    if (from) rows = rows.filter(r => String(r.createdAt).slice(0,10) >= from);
    if (to) rows = rows.filter(r => String(r.createdAt).slice(0,10) <= to);
    if (status) rows = rows.filter(r => normalizeSubmissionStatus(r.status) === status);
    if (includeDeleted === 'deleted') rows = rows.filter(r => Boolean(r.deletedAt));
    if (includeDeleted !== 'all' && includeDeleted !== 'deleted') rows = rows.filter(r => !r.deletedAt);
    if (q) rows = rows.filter(r => `${normalizeReportFormCity(r.city)} ${r.fio} ${r.machineNumber} ${r.category} ${r.description} ${r.online}`.toLowerCase().includes(q));
    const fallbackSortBy = sortBy === 'category' ? 'category' : (sortBy === 'fio' ? 'fio' : 'createdAt');
    const fallbackSortOrder = sortOrder.toLowerCase() === 'asc' ? 1 : -1;
    rows.sort((a,b)=>{
      const av = String(a[fallbackSortBy] || '');
      const bv = String(b[fallbackSortBy] || '');
      if (fallbackSortBy === 'createdAt') return (new Date(av) - new Date(bv)) * fallbackSortOrder;
      return av.localeCompare(bv, 'ru') * fallbackSortOrder;
    });
    if (Number.isFinite(limit) && limit > 0) {
      const start = Number.isFinite(offset) && offset > 0 ? offset : 0;
      rows = rows.slice(start, start + Math.min(limit, 500));
    }
  }

  const items = rows.map((row) => ({ ...row, city: normalizeReportFormCity(row.city), status: normalizeSubmissionStatus(row.status) }));
  res.json({ items, total: rows.length });
});


router.patch('/report-form/submissions/:id/status', async (req,res)=>{
  const submissionId = Number(req.params.id);
  if (!Number.isFinite(submissionId) || submissionId <= 0) return res.status(400).json({ error: 'Некорректный id' });
  const nextStatus = String(req.body?.status || '').trim();
  if (!SUBMISSION_STATUSES.includes(nextStatus)) return res.status(400).json({ error: 'Некорректный статус заявки' });

  if (await reportFormDb.isReady()) {
    const before = await reportFormDb.getSubmissionById(submissionId);
    if (!before) return res.status(404).json({ error: 'Заявка не найдена' });
    if (!canAccessCity(req.authUser, normalizeReportFormCity(before.city))) return denyReportCity(req, res, normalizeReportFormCity(before.city), submissionId);
    const after = await reportFormDb.updateSubmissionStatus(submissionId, nextStatus);
    if (!after) return res.status(404).json({ error: 'Заявка не найдена' });
    await logAudit({ entityType: 'report_form_submission', entityId: submissionId, action: 'status_change', createdBy: auditUser(req), before, after });
    return res.json({ success: true, record: after });
  }

  const rows = getSubmissions();
  const index = rows.findIndex((r) => Number(r.id) === submissionId && !r.deletedAt);
  if (index < 0) return res.status(404).json({ error: 'Заявка не найдена' });
  if (!canAccessCity(req.authUser, normalizeReportFormCity(rows[index].city))) return denyReportCity(req, res, normalizeReportFormCity(rows[index].city), submissionId);
  const before = { ...rows[index], status: normalizeSubmissionStatus(rows[index].status) };
  rows[index] = { ...rows[index], status: nextStatus, updatedAt: new Date().toISOString() };
  writeJson(submissionsPath, rows);
  await logAudit({ entityType: 'report_form_submission', entityId: submissionId, action: 'status_change', createdBy: auditUser(req), before, after: rows[index] });
  return res.json({ success: true, record: rows[index] });
});

router.delete('/report-form/submissions/:id', async (req,res)=>{
  const submissionId = Number(req.params.id);
  if (!Number.isFinite(submissionId) || submissionId <= 0) return res.status(400).json({ error: 'Некорректный id' });

  if (await reportFormDb.isReady()) {
    const before = await reportFormDb.getSubmissionById(submissionId);
    if (!before) return res.status(404).json({ error: 'Заявка не найдена' });
    if (!canAccessCity(req.authUser, normalizeReportFormCity(before.city))) return denyReportCity(req, res, normalizeReportFormCity(before.city), submissionId);
    const deleted = await reportFormDb.deleteSubmission(submissionId);
    if (!deleted) return res.status(404).json({ error: 'Заявка не найдена' });
    return res.json({ success: true });
  }

  const rows = getSubmissions();
  const target = rows.find((r) => Number(r.id) === submissionId);
  if (!target) return res.status(404).json({ error: 'Заявка не найдена' });
  if (!canAccessCity(req.authUser, normalizeReportFormCity(target.city))) return denyReportCity(req, res, normalizeReportFormCity(target.city), submissionId);
  const nextRows = rows.filter((r) => Number(r.id) !== submissionId);
  writeJson(submissionsPath, nextRows);
  return res.json({ success: true });
});

router.get('/report-form/config', async (_req,res)=>{
  try {
    res.json(await loadConfig());
  } catch (error) {
    res.status(500).json({ error: 'Ошибка загрузки конфигурации' });
  }
});
router.put('/report-form/config', async (req,res)=>{
  try {
    const current = await loadConfig();

    const submittedFio = Array.isArray(req.body?.fioOptions) ? req.body.fioOptions.map(v => String(v || '').trim()).filter(Boolean) : null;
    const submittedCategories = Array.isArray(req.body?.categoryOptions) ? req.body.categoryOptions.map(v => String(v || '').trim()).filter(Boolean) : null;

    const c = {
      fioOptions: submittedFio && submittedFio.length ? submittedFio : (current.fioOptions || []),
      categoryOptions: submittedCategories && submittedCategories.length ? submittedCategories : (current.categoryOptions || ['NRP', 'Другое']),
    };

    await saveConfig(c);
    res.json({success:true, config: c});
  } catch (error) {
    res.status(500).json({ error: 'Ошибка сохранения конфигурации' });
  }
});
router.get('/report-form/export.csv', async (req,res)=>{
  const includeDeleted = String(req.query.includeDeleted || 'active').trim();
  const statusFilter = readStatusFilter(req.query);
  if (statusFilter.error) return res.status(400).json({ error: statusFilter.error });
  const { status } = statusFilter;
  const cityScope = cityScopeForQuery(req.authUser);
  const city = String(req.query.city || '').trim();
  const q = String(req.query.q || '').toLowerCase().trim();
  const category = String(req.query.category || '').trim();
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  if (city && !canAccessCity(req.authUser, normalizeReportFormCity(city))) return res.status(403).json({ error: 'Нет доступа к городу заявки' });
  let rows = (await reportFormDb.isReady())
    ? await reportFormDb.listSubmissions({ q, category, from, to, includeDeleted, status, city, cityScope })
    : filterRowsByUserCity(req.authUser, getSubmissions(), (row) => normalizeReportFormCity(row.city));
  if (city) rows = rows.filter((row) => normalizeReportFormCity(row.city) === normalizeReportFormCity(city));
  if (category) rows = rows.filter((row) => row.category === category);
  if (from) rows = rows.filter((row) => String(row.createdAt).slice(0, 10) >= from);
  if (to) rows = rows.filter((row) => String(row.createdAt).slice(0, 10) <= to);
  if (status) rows = rows.filter((row) => normalizeSubmissionStatus(row.status) === status);
  if (includeDeleted === 'deleted') rows = rows.filter((row) => Boolean(row.deletedAt));
  if (includeDeleted !== 'all' && includeDeleted !== 'deleted') rows = rows.filter((row) => !row.deletedAt);
  if (q) rows = rows.filter((row) => `${normalizeReportFormCity(row.city)} ${row.fio} ${row.machineNumber} ${row.category} ${row.description} ${row.online}`.toLowerCase().includes(q));
  await logAudit({ entityType: 'report_form_submission', entityId: 'export.csv', action: 'export_csv', createdBy: auditUser(req), after: { includeDeleted, status, city, category, from, to, q, count: rows.length } });
  const csv = buildCsv(
    ['date','status','city','fio','machine_number','category','online','description','photos','fio_options_snapshot','category_options_snapshot'],
    rows.map(r=>[
      r.createdAt,
      statusLabel(r.status),
      normalizeReportFormCity(r.city),
      r.fio,
      r.machineNumber,
      r.category,
      r.online,
      r.description,
      (r.photos||[]).join(' | '),
      ((r.formListsSnapshot||{}).fioOptions||[]).join(' | '),
      ((r.formListsSnapshot||{}).categoryOptions||[]).join(' | '),
    ])
  );
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.send(csv);
});

module.exports = router;
