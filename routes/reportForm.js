const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { buildCsv } = require('../services/csvService');
const reportFormDb = require('../services/reportFormDb');

const router = express.Router();
const dataDir = path.join(process.cwd(), 'data');
const uploadsDir = path.join(process.cwd(), 'uploads', 'report-form');
const submissionsPath = path.join(dataDir, 'report_form_submissions.json');

const legacyConfigPath = path.join(dataDir, 'report_form_config.json');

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
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (!String(file.mimetype || '').startsWith('image/')) return cb(new Error('Можно загружать только изображения'));
    cb(null, true);
  }
});

function readJson(file, fallback){ try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return fallback; } }
function writeJson(file, value){ fs.mkdirSync(path.dirname(file), {recursive:true}); fs.writeFileSync(file, JSON.stringify(value,null,2)); }
function getSubmissions(){ return readJson(submissionsPath, []); }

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
router.post('/public/report-form/submit', (req,res,next)=>{
  upload.array('photos',5)(req,res,(err)=>{
    if (err) return res.status(400).json({ error: err.message || 'Ошибка загрузки файлов' });
    return next();
  });
}, async (req,res)=>{
  const { city = '', fio, machineNumber, category, description, online } = req.body || {};
  const photos = (req.files || []).map(f => `/uploads/report-form/${path.basename(f.path)}`);
  if (!fio || !machineNumber || !category || !online) return res.status(400).json({ error:'Заполните обязательные поля' });
  if (!photos.length) return res.status(400).json({ error:'Минимум 1 фото обязательно' });
    const config = await loadConfig();
  const formListsSnapshot = {
    fioOptions: Array.isArray(config.fioOptions) ? config.fioOptions : [],
    categoryOptions: Array.isArray(config.categoryOptions) ? config.categoryOptions : [],
  };
  const createdAt = new Date().toISOString();

  if (await reportFormDb.isReady()) {
    await reportFormDb.insertSubmission({ city, fio, machineNumber, category, description, online, photos, formListsSnapshot, createdAt });
  } else {
    const rows = getSubmissions();
    rows.unshift({ id: Date.now(), city, fio, machineNumber, category, description, online, photos, formListsSnapshot, createdAt });
    writeJson(submissionsPath, rows);
  }

  res.json({ success:true });
});

router.get('/report-form/submissions', async (req,res)=>{
  const q = String(req.query.q||'').toLowerCase().trim();
  const category = String(req.query.category||'').trim();
  const from = String(req.query.from||'').trim();
  const to = String(req.query.to||'').trim();
  const limit = Number(req.query.limit);
  const offset = Number(req.query.offset);
  const sortBy = String(req.query.sortBy || '').trim();
  const sortOrder = String(req.query.sortOrder || '').trim();
  const includeDeleted = String(req.query.includeDeleted || 'active').trim();

  let rows;
  if (await reportFormDb.isReady()) {
    rows = await reportFormDb.listSubmissions({ q, category, from, to, limit, offset, sortBy, sortOrder, includeDeleted });
  } else {
    rows = getSubmissions();
    if (category) rows = rows.filter(r => r.category === category);
    if (from) rows = rows.filter(r => String(r.createdAt).slice(0,10) >= from);
    if (to) rows = rows.filter(r => String(r.createdAt).slice(0,10) <= to);
    if (includeDeleted === 'deleted') rows = rows.filter(r => Boolean(r.deletedAt));
    if (includeDeleted !== 'all' && includeDeleted !== 'deleted') rows = rows.filter(r => !r.deletedAt);
    if (q) rows = rows.filter(r => `${r.city} ${r.fio} ${r.machineNumber} ${r.category} ${r.description} ${r.online}`.toLowerCase().includes(q));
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

  res.json({ items: rows, total: rows.length });
});

router.delete('/report-form/submissions/:id', async (req,res)=>{
  const submissionId = Number(req.params.id);
  if (!Number.isFinite(submissionId) || submissionId <= 0) return res.status(400).json({ error: 'Некорректный id' });

  if (await reportFormDb.isReady()) {
    const deleted = await reportFormDb.deleteSubmission(submissionId);
    if (!deleted) return res.status(404).json({ error: 'Заявка не найдена' });
    return res.json({ success: true });
  }

  const rows = getSubmissions();
  const nextRows = rows.filter((r) => Number(r.id) !== submissionId);
  if (nextRows.length === rows.length) return res.status(404).json({ error: 'Заявка не найдена' });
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
  const rows = (await reportFormDb.isReady()) ? await reportFormDb.listSubmissions({ includeDeleted }) : getSubmissions();
  const csv = buildCsv(
    ['date','city','fio','machine_number','category','online','description','photos','fio_options_snapshot','category_options_snapshot'],
    rows.map(r=>[
      r.createdAt,
      r.city,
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
