const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { buildCsv } = require('../services/csvService');

const router = express.Router();
const dataDir = path.join(process.cwd(), 'data');
const uploadsDir = path.join(process.cwd(), 'uploads', 'report-form');
const submissionsPath = path.join(dataDir, 'report_form_submissions.json');
const configPath = path.join(dataDir, 'report_form_config.json');
fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({ storage: multer.diskStorage({ destination: (_r,_f,cb)=>cb(null,uploadsDir), filename: (_r,f,cb)=>cb(null, `${Date.now()}_${Math.random().toString(36).slice(2)}${path.extname(f.originalname||'')}`) }) });

function readJson(file, fallback){ try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return fallback; } }
function writeJson(file, value){ fs.mkdirSync(path.dirname(file), {recursive:true}); fs.writeFileSync(file, JSON.stringify(value,null,2)); }
function getConfig(){ return readJson(configPath, { fioOptions: [], categoryOptions: ['NRP', 'Другое'] }); }
function getSubmissions(){ return readJson(submissionsPath, []); }

router.get('/public/report-form/config', (_req,res)=> res.json(getConfig()));
router.post('/public/report-form/submit', upload.array('photos',5), (req,res)=>{
  const { city = '', fio, machineNumber, category, description, online } = req.body || {};
  const photos = (req.files || []).map(f => `/uploads/report-form/${path.basename(f.path)}`);
  if (!fio || !machineNumber || !category || !online) return res.status(400).json({ error:'Заполните обязательные поля' });
  if (!photos.length) return res.status(400).json({ error:'Минимум 1 фото обязательно' });
  const rows = getSubmissions();
  rows.unshift({ id: Date.now(), city, fio, machineNumber, category, description, online, photos, createdAt: new Date().toISOString() });
  writeJson(submissionsPath, rows);
  res.json({ success:true });
});

router.get('/report-form/submissions', (req,res)=>{
  let rows = getSubmissions();
  const q = String(req.query.q||'').toLowerCase().trim();
  const category = String(req.query.category||'').trim();
  const from = String(req.query.from||'').trim();
  const to = String(req.query.to||'').trim();
  if (category) rows = rows.filter(r => r.category === category);
  if (from) rows = rows.filter(r => String(r.createdAt).slice(0,10) >= from);
  if (to) rows = rows.filter(r => String(r.createdAt).slice(0,10) <= to);
  if (q) rows = rows.filter(r => `${r.city} ${r.fio} ${r.machineNumber} ${r.category} ${r.description} ${r.online}`.toLowerCase().includes(q));
  res.json({ items: rows, total: rows.length });
});
router.get('/report-form/config', (_req,res)=> res.json(getConfig()));
router.put('/report-form/config', (req,res)=>{ const c=getConfig(); c.fioOptions=req.body?.fioOptions||[]; c.categoryOptions=req.body?.categoryOptions||[]; writeJson(configPath,c); res.json({success:true}); });
router.get('/report-form/export.csv', (req,res)=>{ const rows = getSubmissions(); const csv = buildCsv(['date','city','fio','machine_number','category','online','description','photos'], rows.map(r=>[r.createdAt,r.city,r.fio,r.machineNumber,r.category,r.online,r.description,(r.photos||[]).join(' | ')])); res.setHeader('Content-Type','text/csv; charset=utf-8'); res.send(csv); });

module.exports = router;
