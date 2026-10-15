const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { Parser } = require('json2csv');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');
const { getSalarySettings } = require('../services/salarySettings');
const { logAudit } = require('../services/auditService');
const { csvTemplate } = require('../services/csvService');
const { timeAsyncOperation, recordCityScopeDenied } = require('../services/observability');
const { cityScopeForQuery, canAccessCity } = require('../services/authService');
const { cityMeta: buildCityMeta } = require('../services/cityMeta');

const router = express.Router();

const MAX_SALARY_UPLOAD_SIZE = 20 * 1024 * 1024;

function salaryCityMeta(cityScope = [], requestedCity = '') {
    return buildCityMeta({ scope: cityScope, cityFilter: requestedCity, allCitiesLabel: 'Все франшизы' });
}

function currentLogin(req) {
    return req.authUser?.login || req.authUser?.username || '';
}

function denySalaryCity(req, city) {
    recordCityScopeDenied({ module: 'salary', route: req.route?.path || req.path || req.originalUrl || 'unknown', city, user: currentLogin(req) });
    const error = new Error(`Нет доступа к франшизе: ${city}`);
    error.status = 403;
    return error;
}

const upload = multer({ 
    dest: 'uploads/',
    limits: { fileSize: MAX_SALARY_UPLOAD_SIZE },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext !== '.csv') {
            return cb(new Error('Только CSV файлы разрешены!'), false);
        }
        cb(null, true);
    }
});


router.get('/template.csv', async (req, res) => {
    const csv = csvTemplate(
        ['ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название', 'ID вендинга', 'Тип задачи', 'План', 'Факт', 'Регион', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса', 'Резолюция'],
        [{
            'ID задачи': 'TASK-1',
            'ID исполнителя': '100',
            'ФИО исполнителя': 'Иванов Иван',
            'ID слота': 'SLOT-1',
            'ID локации': 'LOC-1',
            'Название': 'Точка 1',
            'ID вендинга': '12345',
            'Тип задачи': 'Инж',
            'План': '2026-05-06 10:00:00',
            'Факт': '2026-05-06 10:30:00',
            'Регион': '76663cd1-710b-490f-aabc-997660fee3f7',
            'Дата создания': '2026-05-06 09:00:00',
            'Дата назначения': '2026-05-06 09:10:00',
            'Итоговый статус': 'Выполнено',
            'Дата итогового статуса': '2026-05-06 10:30:00',
            'Резолюция': ''
        }],
        { delimiter: ',' }
    );
    await logAudit({ entityType: 'salary', entityId: 'template.csv', action: 'template_download', createdBy: req.authUser?.login || '', after: { fileName: 'salary_template.csv' } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="salary_template.csv"');
    res.send(csv);
});

async function handleSalaryUpload(req, res) { return timeAsyncOperation('salary.upload', async () => {
    let outputPath = '', accepted = false;
    try {
        if (!req.file) throw new Error('Файл не загружен');
        
        const groupIntervalMinutes = parseInt(req.body.interval) || 30;
        const fileType = req.body.fileType || 'general'; // Получаем тип файла
        const filePath = req.file.path;
        
        console.log(`\n📁 Обработка файла: ${req.file.originalname}`);
        console.log(`📊 Интервал группировки: ${groupIntervalMinutes} мин`);
        console.log(`📁 Тип файла: ${fileType}`);
        
        const requestedCity = String(req.body.city || '').trim();
        if (requestedCity && !canAccessCity(req.authUser, requestedCity)) {
            throw denySalaryCity(req, requestedCity);
        }
        const salarySettings = await getSalarySettings();
        const cityScope = requestedCity ? [requestedCity] : cityScopeForQuery(req.authUser);
        const cityMeta = salaryCityMeta(cityScope, requestedCity);
        const calculated = await calculateSalary(filePath, fs, groupIntervalMinutes, fileType, salarySettings, { allowedCities: cityScope, background: true, formatReport: true, cityMeta, ...(req.salaryJob ? { resultFiles: { directory: path.resolve(jobDirectory(req)), id: req.salaryJob.id } } : {}), onProgress: progress => { if (req.salaryJob) { req.salaryJob.progress = progress; void req.salaryJob.persist?.(); } } });
        if (calculated.storedResult) {
            await fs.promises.rm(filePath, { force: true }); accepted = true;
            await logAudit({ entityType: 'salary', entityId: req.salaryJob.id, action: 'calculate', createdBy: currentLogin(req), after: { fileType, ...cityMeta } });
            return res.json({ success: true, resultUrl: '/api/salary/jobs/' + req.salaryJob.id + '/result' });
        }
        const formatted = calculated.csv !== undefined ? calculated : require('../services/salaryReportResult').formatSalaryResult(calculated, cityMeta);
        const { csv, cityStats } = formatted;
        outputPath = `uploads/report_${require('crypto').randomUUID()}.csv`;
        await fs.promises.writeFile(outputPath, csv);
        // Удаляем временный файл
        await fs.promises.rm(filePath, { force: true });
        
        setTimeout(() => {
            if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        }, 60000).unref();
        
        await logAudit({
            entityType: 'salary',
            entityId: path.basename(outputPath),
            action: 'calculate',
            createdBy: req.authUser?.login || '',
            after: { fileName: req.file.originalname, fileType, groupIntervalMinutes, ...cityMeta, cityStats, salarySettings }
        });

        accepted = true;
        res.json({
            success: true,
            csvData: csv,
            filename: path.basename(outputPath),
            salarySettings: salarySettings,
            salarySettingsSource: { source: 'settings', updatedAt: new Date().toISOString() },
            ...cityMeta,
            cityStats,
            stats: formatted.stats,
            employees: formatted.employeesData
        });
        
    } catch (error) {
        if (error.message !== 'Файл не загружен' && error.status !== 403) console.error('Ошибка:', error);
        if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(() => {});
        if (outputPath && !accepted) await fs.promises.rm(outputPath, { force: true }).catch(() => {});
        res.status(error.status || 500).json({ success: false, error: error.message, errors: [{ row: 0, column: 'file', value: req.file?.originalname || '', reason: error.message }] });
    } finally {
        if (req.file?.path) await fs.promises.rm(req.file.path, { force: true }).catch(() => {});
        if (outputPath && !accepted) await fs.promises.rm(outputPath, { force: true }).catch(() => {});
    }
}, { requestId: req.requestId, fileName: req.file?.originalname || '', bytes: req.file?.size || 0 }); }
router.post('/upload', upload.single('file'), handleSalaryUpload);

const salaryJobs = new Map();
const salaryJobDirectories = new Set([path.join(process.cwd(), 'data', '.salary-jobs')]);
function jobDirectory(req) { return req.app.locals.salaryJobsDir || path.join(process.cwd(), 'data', '.salary-jobs'); }
function persistSalaryJob(job, file) {
  job.updatedAt = Date.now();
  const data = JSON.stringify({ owner: job.owner, state: job.state, createdAt: job.createdAt, updatedAt: job.updatedAt, progress: job.progress, result: job.result });
  job.write = (job.write || Promise.resolve()).then(async () => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const temporary = file + '.' + require('crypto').randomUUID() + '.tmp';
    try { await fs.promises.writeFile(temporary, data); await fs.promises.rename(temporary, file); }
    finally { await fs.promises.rm(temporary, { force: true }); }
  }).catch(error => console.error('Salary job state:', error.code));
  return job.write;
}

function pruneSalaryJobs() {
  for (const directory of salaryJobDirectories) void fs.promises.readdir(directory, { withFileTypes: true }).then(async entries => {
    for (const entry of entries) {
      if (!entry.isFile() || !/^[a-f0-9-]{36}\.(?:json|result\.json|csv)(?:\..*)?(?:\.tmp)?$/.test(entry.name)) continue;
      const file = path.join(directory, entry.name);
      const stat = await fs.promises.stat(file).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > 15 * 60000) await fs.promises.rm(file, { force: true });
    }
  }).catch(error => console.error("Salary job cleanup:", error.code));
  for (const [id, job] of salaryJobs) if (job.state !== 'running' && Date.now() - job.createdAt > 10 * 60000) salaryJobs.delete(id);
}
const salaryJobTimer = setInterval(pruneSalaryJobs, 60000); salaryJobTimer.unref();
router.post('/jobs', (req, res, next) => {
  pruneSalaryJobs();
  if ([...salaryJobs.values()].filter(job => job.state === 'running').length >= 8) return res.set('Retry-After', '10').status(503).json({ error: 'Очередь расчётов заполнена' });
  next();
}, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });
  while (salaryJobs.size >= 16) {
    const completed = [...salaryJobs].find(([, job]) => job.state !== 'running');
    if (!completed) break; salaryJobs.delete(completed[0]);
  }
  const id = require('crypto').randomUUID();
  const job = { id, owner: currentLogin(req), state: 'running', createdAt: Date.now(), progress: { stage: 'queued', percent: 0 } };
  salaryJobDirectories.add(jobDirectory(req));
  const file = path.join(jobDirectory(req), id + '.json');
  job.persist = () => persistSalaryJob(job, file);
  salaryJobs.set(id, job); req.salaryJob = job;
  await job.persist();
  res.status(202).json({ jobId: id, state: job.state });
  const response = {
    status(code) { job.status = code; return this; },
    json(data) { job.state = data.success ? 'done' : 'failed'; job.result = data; job.progress = { stage: job.state, percent: 100 }; void job.persist(); return this; },
  };
  void handleSalaryUpload(req, response).catch(error => { job.state = 'failed'; job.result = { success: false, error: error.message }; void job.persist(); });
});
async function authorizedJob(req, res) {
  if (!/^[a-f0-9-]{36}$/.test(req.params.id)) { res.status(404).json({ error: 'Расчёт не найден' }); return null; }
  const job = salaryJobs.get(req.params.id) || await fs.promises.readFile(path.join(jobDirectory(req), req.params.id + '.json'), 'utf8').then(JSON.parse).catch(() => null);
  if (!job || job.owner !== currentLogin(req)) { res.status(404).json({ error: 'Расчёт не найден' }); return null; }
  if (Date.now() - (job.updatedAt || job.createdAt) > 10 * 60000) { res.status(410).json({ error: 'Срок хранения расчёта истёк' }); return null; }
  res.set('Cache-Control', 'no-store'); return job;
}
router.get('/jobs/:id', async (req, res) => {
  const job = await authorizedJob(req, res); if (!job) return;
  res.json({ state: job.state, progress: job.progress, ...(job.result ? { result: job.result } : {}) });
});
router.get('/jobs/:id/result', async (req, res) => {
  const job = await authorizedJob(req, res); if (!job) return;
  if (job.state !== 'done') return res.status(409).json({ error: 'Расчёт ещё не готов' });
  res.sendFile(path.resolve(jobDirectory(req), req.params.id + '.result.json'), { dotfiles: 'allow' });
});
router.get('/jobs/:id/csv', async (req, res) => {
  const job = await authorizedJob(req, res); if (!job) return;
  if (job.state !== 'done') return res.status(409).json({ error: 'Расчёт ещё не готов' });
  res.download(path.resolve(jobDirectory(req), req.params.id + '.csv'), 'salary_report.csv', { dotfiles: 'allow' });
});

router.get('/download/:filename', async (req, res) => {
    const filepath = path.join(__dirname, '../uploads', req.params.filename);
    if (fs.existsSync(filepath)) {
        await logAudit({ entityType: 'salary', entityId: req.params.filename, action: 'download', createdBy: req.authUser?.login || '', after: { fileName: req.params.filename } });
        res.download(filepath);
    } else {
        res.status(404).send('Файл не найден');
    }
});

module.exports = router;
module.exports.MAX_SALARY_UPLOAD_SIZE = MAX_SALARY_UPLOAD_SIZE;

