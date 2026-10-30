const { statisticsRange, statisticsFromRows } = require('../services/reportFormStatistics');
const { PLACEMENT_SURVEY, readPlacementSurvey, SURVEY_PHOTO_FIELDS, validateSurveyPhotos } = require('../services/reportFormSurvey');
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { compressReportPhotos } = require('../services/reportPhotoService');
const { buildCsv } = require('../services/csvService');
const { timeAsyncOperation, recordCityScopeDenied, recordCsvUnknownCityRows } = require('../services/observability');
const { logAudit } = require('../services/auditService');
const reportFormDb = require('../services/reportFormDb');
const { canAccessCity, cityScopeForQuery, filterRowsByUserCity } = require('../services/reportFormCityAccess');
const { DEFAULT_CITY_SCOPE, cityFolderCode, listCities, normalizeCityName, cityKey } = require('../services/reportFormCityDirectory');
const { getVendingsIndex } = require('../services/vendingsIndexService');
const { buildCityValueDiagnostics } = require('../services/reportFormCityDiagnostics');
const { sendReportFormAssigneeMention } = require('../services/telegramService');
const { normalizeReportMachineNumber } = require('../services/reportFormMachineNumber');
const { saveJsonSubmissionDeduplicated, drainDuplicatePhotoCleanup } = require('../services/reportFormDuplicateFiles');
const { requestKey } = require('../services/reportSubmissionAttempt');
const { buildReportFormSnapshot } = require('../services/reportFormSnapshot');

const router = express.Router();
const { clientKey, limit: clientLimit } = require('../services/reportFormClientLimit');
router.use('/public/report-form', clientKey);
const dataDir = path.join(process.cwd(), 'data');
const uploadsDir = path.join(process.cwd(), 'uploads', 'report-form');
const submissionsPath = path.join(dataDir, 'report_form_submissions.json');
const MAX_REPORT_PHOTOS = 5;
const MAX_REPORT_PHOTO_SIZE = 50 * 1024 * 1024;
const ALLOWED_PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif']);
const IPHONE_PHOTO_EXTENSIONS = new Set(['.heic', '.heif']);
const PHOTO_MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/pjpeg': '.jpg',
  'image/x-png': '.png',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/heic-sequence': '.heic',
  'image/heif-sequence': '.heif',
};
const SUBMISSION_STATUSES = reportFormDb.SUBMISSION_STATUSES || ['new', 'in_progress', 'done', 'rejected'];
const DEFAULT_OFFLINE_REASON_OPTIONS = ['Заведение закрылось', 'Закрылось на ремонт', 'Сломана розетка', 'Отключили люди', 'Закрыто на выходных'];
const DEFAULT_CATEGORY_RULES = {
  'Воблеры': { onlineTitle: 'Воблер обработан?', positiveAnswer: 'Обработан', negativeAnswer: 'Не обработан', photoLabel: 'Фото помещения', photoRequired: true, commentRequiredWhenNegative: true, negativeCommentPlaceholder: 'Укажите причину, почему воблер не обработан...', offlineReasonRequired: false },
  'Замена СИМ': { onlineTitle: 'СИМ заменена?', positiveAnswer: 'Заменили', negativeAnswer: 'Не заменили', photoLabel: 'Фото помещения', photoRequired: true, commentRequiredWhenNegative: false, offlineReasonRequired: false },
};
const DEFAULT_MAINTENANCE = { title: 'Форма отключена', message: 'На техническое обслуживание, скоро мы вернемся.', until: '' };

const legacyConfigPath = path.join(dataDir, 'report_form_config.json');

function normalizeReportFormCity(city) {
  return normalizeCityName(city) || DEFAULT_CITY_SCOPE[0];
}


function normalizeOfflineReasonOptions(values) {
  const normalized = Array.isArray(values) ? values.map((value) => String(value || '').trim()).filter(Boolean) : [];
  return [...new Set(normalized.length ? normalized : DEFAULT_OFFLINE_REASON_OPTIONS)];
}

function normalizeCategoryRules(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries(Object.entries({ ...DEFAULT_CATEGORY_RULES, ...source }).map(([category, rule]) => [String(category || '').trim(), {
    onlineTitle: String(rule?.onlineTitle || '').trim(),
    positiveAnswer: String(rule?.positiveAnswer || '').trim(),
    negativeAnswer: String(rule?.negativeAnswer || '').trim(),
    photoLabel: String(rule?.photoLabel || '').trim(),
    photoRequired: rule?.photoRequired !== false,
    slaText: String(rule?.slaText || '').trim(),
    slaHours: Number.isFinite(Number(rule?.slaHours)) ? Number(rule.slaHours) : 0,
    slaByCity: rule?.slaByCity && typeof rule.slaByCity === 'object' && !Array.isArray(rule.slaByCity) ? Object.fromEntries(Object.entries(rule.slaByCity).map(([city, text]) => [normalizeReportFormCity(city), String(text || '').trim()]).filter(([, text]) => text)) : {},
    commentRequiredWhenNegative: Boolean(rule?.commentRequiredWhenNegative),
    negativeCommentPlaceholder: String(rule?.negativeCommentPlaceholder || '').trim(),
    commentTemplates: Array.isArray(rule?.commentTemplates) ? [...new Set(rule.commentTemplates.map((item) => String(item || '').trim()).filter(Boolean))].slice(0, 12) : [],
    offlineReasonRequired: rule?.offlineReasonRequired !== false,
  }]).filter(([category]) => category));
}

function categoryRuleFor(category = '', config = {}) {
  const rules = normalizeCategoryRules(config.categoryRules);
  return rules[String(category || '').trim()] || {};
}

function normalizeMaintenanceSettings(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    title: String(source.title || DEFAULT_MAINTENANCE.title).trim() || DEFAULT_MAINTENANCE.title,
    message: String(source.message || DEFAULT_MAINTENANCE.message).trim() || DEFAULT_MAINTENANCE.message,
    until: String(source.until || '').trim(),
  };
}

function isReportFormDisabled(config = {}, now = new Date()) {
  if (config.isDisabled) return true;
  const untilMs = Date.parse(config.maintenance?.until || '');
  return Number.isFinite(untilMs) && untilMs > now.getTime();
}

function normalizeOfflineReason(value = '', options = DEFAULT_OFFLINE_REASON_OPTIONS) {
  const reason = String(value || '').trim();
  return normalizeOfflineReasonOptions(options).includes(reason) ? reason : '';
}

function descriptionWithOfflineReason(description = '', offlineReason = '', options = DEFAULT_OFFLINE_REASON_OPTIONS) {
  const cleanDescription = String(description || '').trim();
  const cleanReason = normalizeOfflineReason(offlineReason, options);
  if (!cleanReason) return cleanDescription;
  return [`Причина не в сети: ${cleanReason}`, cleanDescription].filter(Boolean).join('\n');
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

function cityScopeLabel(scope = []) {
  return Array.isArray(scope) && scope.length ? scope.join(' | ') : 'Все города';
}

function reportFormCityMeta(filters = {}) {
  return {
    cityScope: Array.isArray(filters.cityScope) ? filters.cityScope : [],
    cityScopeLabel: cityScopeLabel(filters.cityScope),
    cityFilter: filters.city ? normalizeReportFormCity(filters.city) : '',
  };
}

function emptyFioCities(config = {}) {
  const byCity = config.fioOptionsByCity && typeof config.fioOptionsByCity === 'object' ? config.fioOptionsByCity : {};
  const cities = Array.isArray(config.cityOptions) ? config.cityOptions : reportFormCities();
  return cities.filter((city) => !Array.isArray(byCity[city]) || byCity[city].length === 0);
}

function visibleRowsByCity(rows = []) {
  return rows.reduce((acc, row) => {
    const city = normalizeReportFormCity(row.city);
    acc[city] = (acc[city] || 0) + 1;
    return acc;
  }, {});
}

function reportFormCityStats(rows = [], config = {}) {
  return {
    totalVisibleRows: rows.length,
    visibleRowsByCity: visibleRowsByCity(rows),
    emptyFioCities: emptyFioCities(config),
    unknownFioCities: unknownFioCities(config),
    missingCityRows: missingCityRows(rows),
  };
}

function formatCityCounts(counts = {}) {
  const entries = Object.entries(counts);
  return entries.length ? entries.map(([city, count]) => `${city}: ${count}`).join(' | ') : 'Нет строк';
}


function readReportFormFilters(req, options = {}) {
  const statusFilter = readStatusFilter(req.query);
  if (statusFilter.error) return { error: statusFilter.error };
  const filters = {
    statsPeriod: Math.min(3650, Math.max(0, Number(req.query.statsPeriod) || 0)),
    q: String(req.query.q || '').toLowerCase().trim(),
    category: String(req.query.category || '').trim(),
    city: String(req.query.city || '').trim(),
    from: String(req.query.from || '').trim(),
    to: String(req.query.to || '').trim(),
    includeDeleted: String(req.query.includeDeleted || 'active').trim(),
    status: statusFilter.status,
    cityScope: cityScopeForQuery(req.authUser),
  };
  if (options.includePaging) {
    filters.limit = Math.max(1, Math.min(500, Number(req.query.limit) || 20));
    filters.offset = Number(req.query.offset);
    filters.sortBy = String(req.query.sortBy || '').trim();
    filters.sortOrder = String(req.query.sortOrder || '').trim();
  }
  try { if (reportFormDb.reportDateBoundary) for (const value of [filters.from, filters.to]) if (value) reportFormDb.reportDateBoundary(value); }
  catch (error) { return { error: error.message }; }
  return { filters };
}

function reportFormSearchText(row) {
  return `${normalizeReportFormCity(row.city)} ${row.fio} ${row.machineNumber} ${row.category} ${row.description} ${row.online}`.toLowerCase();
}

function reportFormRowMatchesFilters(row, filters) {
  if (filters.city && normalizeReportFormCity(row.city) !== normalizeReportFormCity(filters.city)) return false;
  if (filters.category && row.category !== filters.category) return false;
  if (filters.from && Date.parse(row.createdAt) < Date.parse(filters.from + 'T00:00:00+03:00')) return false;
  if (filters.to && Date.parse(row.createdAt) >= Date.parse(filters.to + 'T00:00:00+03:00') + 86400000) return false;
  if (filters.status && normalizeSubmissionStatus(row.status) !== filters.status) return false;
  if (filters.includeDeleted === 'deleted' && !row.deletedAt) return false;
  if (filters.includeDeleted !== 'all' && filters.includeDeleted !== 'deleted' && row.deletedAt) return false;
  if (filters.q && !reportFormSearchText(row).includes(filters.q)) return false;
  return true;
}

function sortReportFormRows(rows, filters) {
  const fallbackSortBy = filters.sortBy === 'category' ? 'category' : (filters.sortBy === 'fio' ? 'fio' : 'createdAt');
  const fallbackSortOrder = String(filters.sortOrder || '').toLowerCase() === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const av = String(a[fallbackSortBy] || '');
    const bv = String(b[fallbackSortBy] || '');
    if (fallbackSortBy === 'createdAt') return (new Date(av) - new Date(bv)) * fallbackSortOrder;
    return av.localeCompare(bv, 'ru') * fallbackSortOrder;
  });
  return rows;
}

async function listReportFormRows(req, options = {}) {
  const { filters, error } = readReportFormFilters(req, options);
  if (error) return { error, status: 400 };
  if (filters.city && !canAccessCity(req.authUser, normalizeReportFormCity(filters.city))) {
    const city = normalizeReportFormCity(filters.city);
    const route = req.route?.path || req.path || req.originalUrl || 'unknown';
    recordCityScopeDenied({ module: 'report-form', route, city, user: auditUser(req) });
    await logAudit({ entityType: 'security', entityId: 'report_form_city_scope', action: 'city_scope_denied', createdBy: auditUser(req), after: { module: 'report-form', route, city, cityScope: filters.cityScope, cityScopeLabel: cityScopeLabel(filters.cityScope), operation: options.includePaging ? 'list_submissions' : 'export_csv' } });
    return { error: 'Нет доступа к городу заявки', status: 403 };
  }
  if (options.statistics && await reportFormDb.isReady()) return { filters, statistics: await reportFormDb.submissionStatistics(filters, options.statistics) };
  if (await reportFormDb.isReady()) {
    const rows = await reportFormDb.listSubmissions({ ...filters, compact: Boolean(options.includePaging) });
    const summary = options.includePaging && reportFormDb.submissionSummary ? await reportFormDb.submissionSummary(filters) : null;
    return { rows, filters, summary };
  }

  let rows = filterRowsByUserCity(req.authUser, getSubmissions(), (row) => normalizeReportFormCity(row.city));
  rows = rows.filter((row) => reportFormRowMatchesFilters(row, filters));
  if (options.statistics) return { filters, statistics: statisticsFromRows(rows, options.statistics) };
  const allRows = rows;
  if (options.includePaging) {
    rows = sortReportFormRows(rows, filters);
    const limit = Number(filters.limit);
    if (Number.isFinite(limit) && limit > 0) {
      const start = Number.isFinite(filters.offset) && filters.offset > 0 ? filters.offset : 0;
      rows = rows.slice(start, start + Math.min(limit, 500));
    }
  }
  return { rows, filters, summary: { total: allRows.length, visibleRowsByCity: visibleRowsByCity(allRows), missingCityRows: missingCityRows(allRows), categoryCounts: allRows.filter(row => !filters.statsPeriod || Date.parse(row.createdAt) >= (Math.floor(Date.now() / 86400000 + 3 / 24) * 86400000 - 3 * 3600000 - (filters.statsPeriod - 1) * 86400000)).reduce((acc, row) => { acc[row.category] = (acc[row.category] || 0) + 1; return acc; }, {}) } };
}


async function denyReportCity(req, res, city, submissionId = '') {
  const route = req.route?.path || req.path || req.originalUrl || 'unknown';
  const cityScope = cityScopeForQuery(req.authUser);
  recordCityScopeDenied({ module: 'report-form', route, city, user: auditUser(req) });
  await logAudit({ entityType: 'security', entityId: submissionId || 'report_form_city_scope', action: 'city_scope_denied', createdBy: auditUser(req), after: { module: 'report-form', route, city, submissionId, cityScope, cityScopeLabel: cityScopeLabel(cityScope) } });
  return res.status(403).json({ error: 'Нет доступа к городу заявки' });
}


async function notifyReportFormAssignee(record = {}, { reason = '', by = '' } = {}) {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) return { skipped: true, reason: 'empty_reason' };
  try {
    const result = await sendReportFormAssigneeMention(record, { reason: cleanReason, by });
    await logAudit({ entityType: 'report_form_submission', entityId: record.id || 'unknown', action: 'telegram_assignee_mention', createdBy: by, after: { reason: cleanReason, assignee: record.assignee || '', notification: result } });
    return result;
  } catch (error) {
    const result = { sent: false, error: error.message || 'Telegram send failed' };
    await logAudit({ entityType: 'report_form_submission', entityId: record.id || 'unknown', action: 'telegram_assignee_mention_failed', createdBy: by, after: { reason: cleanReason, assignee: record.assignee || '', error: result.error } });
    return result;
  }
}

async function auditPublicSubmit(req, action, after = {}) {
  await logAudit({ entityType: 'report_form_public_submit', entityId: action, action, createdBy: auditUser(req), after });
}

function normalizeFioOptions(values) {
  return Array.isArray(values) ? values.map((v)=>String(v||'').trim()).filter(Boolean) : [];
}

function normalizeFioOptionsByCity(config = {}) {
  const hasCityLists = Object.prototype.hasOwnProperty.call(config || {}, 'fioOptionsByCity');
  const byCity = config && typeof config.fioOptionsByCity === 'object' && !Array.isArray(config.fioOptionsByCity) ? config.fioOptionsByCity : {};
  const normalized = {};
  const entries = hasCityLists
    ? [...reportFormCities().map((city) => [city, byCity[city] || []]), ...Object.entries(byCity).filter(([city]) => !reportFormCities().some((knownCity) => cityKey(knownCity) === cityKey(city)))]
    : Object.entries(byCity);
  entries.forEach(([city, values]) => {
    const normalizedCity = normalizeReportFormCity(city);
    normalized[normalizedCity] = [...new Set(normalizeFioOptions(values))];
  });
  const legacy = normalizeFioOptions(config?.fioOptions);
  if (!hasCityLists && legacy.length && !normalized[DEFAULT_CITY_SCOPE[0]]) normalized[DEFAULT_CITY_SCOPE[0]] = [...new Set(legacy)];
  return normalized;
}

function flattenFioOptionsByCity(fioOptionsByCity = {}) {
  return [...new Set(Object.values(fioOptionsByCity).flat().map((v)=>String(v||'').trim()).filter(Boolean))];
}

function reportFormCityRecords() {
  return listCities().filter((city) => city.isActive !== false);
}

function reportFormCities() {
  return reportFormCityRecords().map((city) => city.name);
}

function reportFormCityDirectorySnapshot() {
  return reportFormCityRecords().map((city) => ({ key: city.key, name: city.name, aliases: Array.isArray(city.aliases) ? [...city.aliases] : [] }));
}

function unknownFioCities(config = {}) {
  const byCity = config.fioOptionsByCity && typeof config.fioOptionsByCity === 'object' ? config.fioOptionsByCity : {};
  const knownKeys = new Set(reportFormCities().map((city) => cityKey(city)));
  return Object.keys(byCity).filter((city) => city && !knownKeys.has(cityKey(city)));
}

function missingCityRows(rows = []) {
  return rows.filter((row) => !String(row.city || '').trim()).length;
}


function publicReportFormConfig(config = {}) {
  const activeCities = reportFormCities();
  const byCity = config.fioOptionsByCity && typeof config.fioOptionsByCity === 'object' ? config.fioOptionsByCity : {};
  const fioOptionsByCity = Object.fromEntries(activeCities.map((city) => [city, Array.isArray(byCity[city]) ? byCity[city] : []]));
  return {
    ...config,
    placementSurvey: PLACEMENT_SURVEY,
    uploadProtocol: 'chunks-v1',
    isDisabled: isReportFormDisabled(config),
    fioOptionsByCity,
    fioOptions: flattenFioOptionsByCity(fioOptionsByCity),
    cityOptions: activeCities,
    cityDiagnostics: {
      emptyFioCities: emptyFioCities({ ...config, fioOptionsByCity, cityOptions: activeCities }),
      unknownFioCities: [],
    },
  };
}

function ensureReportCategoryOptions(options = []) {
  const values = [...new Set((options || []).map((v)=>String(v||'').trim()).filter(Boolean))];
  if (!values.some((value) => /воблер/i.test(value))) values.push('Воблеры');
  if (!values.some((value) => /(замена\s*сим|сим|sim)/i.test(value))) values.push('Замена СИМ');
  return values;
}

function isVoblerCategory(value = '') {
  return /воблер/i.test(String(value || ''));
}

function normalizeConfig(config){
  const fioOptionsByCity = normalizeFioOptionsByCity(config);
  const fioOptions = flattenFioOptionsByCity(fioOptionsByCity);
  const categoryOptions = Array.isArray(config?.categoryOptions) ? config.categoryOptions.map((v)=>String(v||'').trim()).filter(Boolean) : [];
  const normalized = {
    fioOptions,
    fioOptionsByCity,
    cityOptions: reportFormCities(),
    categoryOptions: ensureReportCategoryOptions(categoryOptions.length ? categoryOptions : ['NRP', 'Другое']),
    offlineReasonOptions: normalizeOfflineReasonOptions(config?.offlineReasonOptions),
    categoryRules: normalizeCategoryRules(config?.categoryRules),
    maintenance: normalizeMaintenanceSettings(config?.maintenance),
    isDisabled: Boolean(config?.isDisabled),
  };
  normalized.citySource = 'cityDirectory';
  normalized.cityDirectory = reportFormCityDirectorySnapshot();
  normalized.cityDiagnostics = {
    emptyFioCities: emptyFioCities(normalized),
    unknownFioCities: unknownFioCities(normalized),
  };
  return normalized;
}
fs.mkdirSync(uploadsDir, { recursive: true });

function reportPhotoExtension(file = {}) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ALLOWED_PHOTO_EXTENSIONS.has(ext)) return ext;
  return PHOTO_MIME_EXTENSIONS[String(file.mimetype || '').toLowerCase()] || '';
}

const upload = multer({
  storage: multer.diskStorage({ destination: (_r,_f,cb)=>cb(null,uploadsDir), filename: (_r,f,cb)=>cb(null, `${Date.now()}_${Math.random().toString(36).slice(2)}${reportPhotoExtension(f)}`) }),
  limits: { fileSize: MAX_REPORT_PHOTO_SIZE, files: MAX_REPORT_PHOTOS + 3 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    const hasAllowedExtension = ALLOWED_PHOTO_EXTENSIONS.has(ext);
    const hasAllowedMime = Boolean(PHOTO_MIME_EXTENSIONS[mime]);
    const isIphonePhoto = IPHONE_PHOTO_EXTENSIONS.has(ext);
    const browserOmittedMime = !mime || ['application/octet-stream', 'binary/octet-stream'].includes(mime);
    if ((!hasAllowedExtension && !hasAllowedMime) || (!hasAllowedMime && !isIphonePhoto && !(hasAllowedExtension && browserOmittedMime))) {
      return cb(new Error('Можно загружать только изображения JPG, PNG, WEBP, GIF или HEIC/HEIF'));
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


const publicSubmitRateLimit = clientLimit('submit', { perClient: 40, perIp: 1200 });


async function loadConfig() {
  if (await reportFormDb.isReady()) {
    return normalizeConfig(await reportFormDb.getConfig());
  }
  return normalizeConfig(readJson(legacyConfigPath, { fioOptions: [], categoryOptions: ['NRP', 'Другое', 'Воблеры'] }));
}

let publicConfigCached = null;
let publicConfigFlight = null;
let publicConfigGeneration = 0;
function invalidatePublicConfig() {
  publicConfigGeneration += 1;
  publicConfigCached = null;
  publicConfigFlight = null;
}
async function loadPublicConfig() {
  if (publicConfigCached && publicConfigCached.expires > Date.now()) return publicConfigCached.value;
  if (publicConfigFlight) return publicConfigFlight;
  const generation = publicConfigGeneration;
  const flight = loadConfig().then(config => {
    const value = publicReportFormConfig(config);
    if (generation === publicConfigGeneration) publicConfigCached = { value, expires: Date.now() + 15000 };
    return value;
  });
  publicConfigFlight = flight;
  try { return await flight; }
  finally { if (publicConfigFlight === flight) publicConfigFlight = null; }
}
async function saveConfig(config) {
  const normalized = normalizeConfig(config);
  if (await reportFormDb.isReady()) {
    await reportFormDb.saveConfig(normalized);
    invalidatePublicConfig();
    return normalized;
  }
  writeJson(legacyConfigPath, normalized);
  invalidatePublicConfig();
  return normalized;
}


router.get('/report-form/cities', (req, res) => {
  res.json({ cities: reportFormCityRecords().filter((city) => canAccessCity(req.authUser, city.name)), cityScope: cityScopeForQuery(req.authUser) });
});

function reportFormCityDataDir(city = '') {
  return path.join(dataDir, cityFolderCode(normalizeReportFormCity(city)) || cityFolderCode(DEFAULT_CITY_SCOPE[0]));
}

function publicMachineInfo(row = {}) {
  return {
    displayNumber: row.displayNumber || '',
    placeName: row.placeName || '',
    address: row.address || '',
    status: row.status || '',
    totalCells: Number.isFinite(row.totalCells) ? row.totalCells : null,
    freeCells: Number.isFinite(row.freeCells) ? row.freeCells : null,
    dustPercent: Number.isFinite(row.dustPercent) ? row.dustPercent : null,
  };
}

router.get('/public/report-form/machine-lookup', async (req, res) => {
  try {
    const city = normalizeReportFormCity(req.query.city);
    const q = String(req.query.q || '').trim().toLowerCase();
    const normalizedQ = normalizeReportMachineNumber(q);
    if (q.length < 2 && normalizedQ.length < 2) return res.json({ city, items: [] });
    const index = getVendingsIndex(reportFormCityDataDir(city));
    const exact = index.byDisplayNumber?.get(q) || index.byDisplayNumber?.get(normalizedQ);
    const rows = exact ? [exact] : (index.rows || []).filter((row) => {
      const raw = String(row.displayNumber || '').toLowerCase();
      const normalized = normalizeReportMachineNumber(row.displayNumber);
      return raw.includes(q) || (normalizedQ && normalized.includes(normalizedQ));
    }).slice(0, 10);
    res.json({ city, sourceFile: index.metadata?.sourceFile || '', items: rows.map(publicMachineInfo) });
  } catch (error) {
    res.status(500).json({ error: 'Не удалось найти аппарат' });
  }
});

async function stationSurveyStatus(machineNumber) {
  if (await reportFormDb.isReady()) return reportFormDb.placementSurveyStatus(machineNumber);
  return require('../services/reportFormSurveyStatus').surveyStatusFromRows(getSubmissions(), machineNumber);
}
async function hasCompletedStationSurvey(machineNumber) {
  return (await stationSurveyStatus(machineNumber)).completed;
}
router.get('/public/report-form/survey-status', clientLimit('survey-status', { perClient: 120, perIp: 2400 }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const machineNumber = normalizeReportMachineNumber(req.query.machineNumber);
  if (!machineNumber || machineNumber.length > 255) return res.status(400).json({ error: 'Укажите номер аппарата' });
  try { res.json({ machineNumber, ...await stationSurveyStatus(machineNumber) }); }
  catch (error) { res.status(503).json({ error: 'Не удалось проверить опрос аппарата' }); }
});

// Compatibility for already open forms: no report lookup or duplicate decision.
router.get('/public/report-form/duplicates', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ count: 0, items: [] });
});

router.get('/public/report-form/config', async (_req,res)=>{
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await loadPublicConfig());
  } catch (error) {
    res.status(error.status || 500).json({ error: 'Ошибка загрузки конфигурации' });
  }
});
async function completedPublicAttempt(body, existingConfig) {
    const key = requestKey(body.requestKey);
    if (!key) return null;
    const config = existingConfig || await loadConfig();
    const reason = normalizeOfflineReason(body.offlineReason, config.offlineReasonOptions || DEFAULT_OFFLINE_REASON_OPTIONS);
    const survey = readPlacementSurvey(body.surveyAnswers, body.surveyVersion);
    const payload = { city: normalizeReportFormCity(body.city), fio: String(body.fio || '').trim(), machineNumber: normalizeReportMachineNumber(body.machineNumber), category: String(body.category || '').trim(), online: String(body.online || '').trim(),
      description: descriptionWithOfflineReason(String(body.description || '').trim(), reason, config.offlineReasonOptions || DEFAULT_OFFLINE_REASON_OPTIONS), formListsSnapshot: { placementSurvey: survey } };
    let result = null;
    if (await reportFormDb.isReady()) result = await reportFormDb.completedAttempt(key, require('../services/reportSubmissionAttempt').requestFingerprint(payload));
    else {
      const record = getSubmissions().find(row => row.requestKey === key || row.attemptAliases?.some(alias => alias.key === key));
      if (record) {
        const fingerprint = record.attemptAliases?.find(alias => alias.key === key)?.fingerprint || require('../services/reportSubmissionAttempt').requestFingerprint(record);
        if (record.deletedAt || fingerprint !== require('../services/reportSubmissionAttempt').requestFingerprint(payload)) throw Object.assign(new Error('Ключ отправки уже использован или отчёт удалён'), { status: 409 });
        result = { success: true, submissionId: record.id, deduplicated: true, replayed: true };
      }
    }
    return result;
}
router.post('/public/report-form/attempt', clientLimit('attempt', { perClient: 120, perIp: 2400 }), async (req, res) => {
  try {
    const body = req.body || {}, key = requestKey(body.requestKey);
    if (!key) return res.status(400).json({ error: 'Нет ключа отправки' });
    const result = await completedPublicAttempt(body);
    res.set('Cache-Control', 'no-store').json(result || { completed: false });
  } catch (error) { res.status(error.status || 500).json({ error: 'Не удалось проверить отправку' }); }
});
const stagedUploads = require('../services/reportResumableUploads').createUploadStore({ root: path.join(dataDir, '.report-form-upload') });
const staged = fn => async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json(await fn(req)); }
  catch (error) { const result = require('../services/reportUploadError').reportUploadError(error, req, req.route?.path || 'stage'); res.set('Cache-Control', 'no-store').status(result.status).json(result.data); }
};
router.post('/public/report-form/uploads', clientLimit('upload-create', { perClient: 160, perIp: 4000 }), staged(req => stagedUploads.create(req.body || {})));
router.post('/public/report-form/uploads/discard', clientLimit('upload-discard', { perClient: 160, perIp: 4000 }), staged(async req => {
  const key=requestKey(req.body?.requestKey), refs=req.body?.uploadedPhotos;
  if(!key||!Array.isArray(refs)||refs.length>8||refs.some(ref=>!ref||!/^[a-f0-9]{48}$/.test(ref.token||'')))throw Object.assign(new Error('Некорректные загрузки фото'),{status:400});
  await stagedUploads.discard(refs,key);return{success:true};
}));
router.get('/public/report-form/uploads/:token', clientLimit('upload-status', { perClient: 1200, perIp: 20000 }), staged(req => stagedUploads.status(req.params.token)));
router.post('/public/report-form/uploads/:token/chunk', clientLimit('upload-chunk', { perClient: 5000, perIp: 60000 }), express.raw({ type: 'application/octet-stream', limit: 256 * 1024 }), staged(req => stagedUploads.append(req.params.token, Number(req.query.offset), req.body)));
router.post('/public/report-form/submit', publicSubmitRateLimit, async (req,res,next)=>{
  if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'uploadedPhotos')) {
    try {
      if (!Array.isArray(req.body.uploadedPhotos) || req.body.uploadedPhotos.length > 8) return res.status(400).json({ error: 'Некорректный набор фотографий' });
      req.reportConfig = await loadConfig();
      const completed = await completedPublicAttempt(req.body, req.reportConfig); req.attemptChecked = true;
      if (completed) { void stagedUploads.discard(req.body.uploadedPhotos, requestKey(req.body.requestKey)); return res.set('Cache-Control', 'no-store').json(completed); }
      req.files = await stagedUploads.materialize(requestKey(req.body.requestKey), req.body.uploadedPhotos, uploadsDir); return next(); }
    catch (error) { const result = require('../services/reportUploadError').reportUploadError(error, req, 'finalize'); return res.status(result.status).json(result.data); }
  }
  upload.fields([{ name: 'photos', maxCount: MAX_REPORT_PHOTOS }, ...Object.values(SURVEY_PHOTO_FIELDS).map(name => ({ name, maxCount: 1 }))])(req,res,(err)=>{
    req.files = Object.values(req.files || {}).flat();
    if (err) {
      cleanupUploadedFiles(req.files || []);
      if (['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EROFS'].includes(err.code)) { const result = require('../services/reportUploadError').reportUploadError(err, req, 'multipart'); result.data.fallbackAllowed = false; return res.status(result.status).json(result.data); }
      return res.status(400).json({ error: err.message || 'Ошибка загрузки файлов' });
    }
    return next();
  });
}, async (req,res)=>timeAsyncOperation('report_form.upload_submit', async () => {
  const config = req.reportConfig || await loadConfig();
  if (isReportFormDisabled(config)) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'form_disabled', { reason: 'maintenance', maintenance: config.maintenance });
    return res.status(503).json({ error: config.maintenance?.message || DEFAULT_MAINTENANCE.message, code: 'REPORT_FORM_DISABLED', maintenance: config.maintenance || DEFAULT_MAINTENANCE });
  }
  const body = req.body || {};
  const selectedCity = String(body.city || '').trim();
  const selectedFio = String(body.fio || '').trim();
  const machineNumberValue = normalizeReportMachineNumber(body.machineNumber);
  const categoryValue = String(body.category || '').trim();
  const descriptionValue = String(body.description || '').trim();
  const onlineValue = String(body.online || '').trim();
  const categoryRule = categoryRuleFor(categoryValue, config);
  const offlineReasonOptions = config.offlineReasonOptions || DEFAULT_OFFLINE_REASON_OPTIONS;
  const offlineReasonValue = normalizeOfflineReason(body.offlineReason, offlineReasonOptions);
  const normalizedCity = normalizeReportFormCity(selectedCity);
  const mainPhotos = () => (req.files || []).filter(f => f.fieldname === 'photos');
  let photos = mainPhotos().map(f => `/uploads/report-form/${path.basename(f.path)}`);
  if (!selectedCity || !selectedFio || !machineNumberValue || !categoryValue || !onlineValue) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'required_fields', city: normalizedCity });
    return res.status(400).json({ error:'Заполните обязательные поля' });
  }
  if (categoryRule.photoRequired !== false && !photos.length) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'missing_photo', city: normalizedCity });
    return res.status(400).json({ error:'Минимум 1 фото обязательно' });
  }
  if (categoryRule.offlineReasonRequired !== false && onlineValue === (categoryRule.negativeAnswer || 'Нет') && !offlineReasonValue) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'offline_reason_required', city: normalizedCity, category: categoryValue });
    return res.status(400).json({ error:'Выберите причину, почему аппарат не в сети' });
  }
  if (categoryRule.commentRequiredWhenNegative && onlineValue === categoryRule.negativeAnswer && !descriptionValue) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'vobler_unprocessed_reason_required', city: normalizedCity, category: categoryValue });
    return res.status(400).json({ error:'Укажите причину в комментарии для необработанного воблера' });
  }
  const cityOptions = Array.isArray(config.cityOptions) ? config.cityOptions : [];
  const categoryOptions = Array.isArray(config.categoryOptions) ? config.categoryOptions : [];
  const fioOptionsForCity = Array.isArray(config.fioOptionsByCity?.[normalizedCity]) ? config.fioOptionsByCity[normalizedCity] : [];
  if (cityOptions.length && !cityOptions.includes(normalizedCity)) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'invalid_city', city: normalizedCity, cityOptions });
    return res.status(400).json({ error:'Некорректный город' });
  }
  if (!fioOptionsForCity.includes(selectedFio)) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'fio_city_mismatch', city: normalizedCity, fio: selectedFio });
    return res.status(400).json({ error:'Выбранное ФИО не относится к выбранному городу' });
  }
  if (categoryOptions.length && !categoryOptions.includes(categoryValue)) {
    cleanupUploadedFiles(req.files || []);
    await auditPublicSubmit(req, 'validation_error', { reason: 'invalid_category', city: normalizedCity, category: categoryValue });
    return res.status(400).json({ error:'Некорректная категория' });
  }
  let placementSurvey, surveyPhotos;
  try {
    placementSurvey = readPlacementSurvey(body.surveyAnswers, body.surveyVersion);
    const included = body.surveyCompetitorInStationPhoto;
    if (included !== undefined && !['true', 'false'].includes(included)) throw Object.assign(new Error('Некорректная отметка о фото конкурента.'), { status: 400 });
    surveyPhotos = validateSurveyPhotos(placementSurvey, req.files || [], included === 'true');
    if (body.surveyPolicy === 'first-report' && !placementSurvey && !await hasCompletedStationSurvey(machineNumberValue)) {
      // An accepted network attempt remains confirmable after the survey expires.
      // Its replay is a receipt, not a new weekly report.
      const accepted = !req.attemptChecked && requestKey(body.requestKey) ? await completedPublicAttempt(body, config) : null;
      if (accepted) { cleanupUploadedFiles(req.files || []); return res.json({ ...accepted, city: normalizedCity }); }
      const error = new Error('По этому аппарату нужен новый опрос: прошло 7 суток с последнего заполненного опроса либо его ещё не было. Ответьте на вопросы и прикрепите новые фото опроса.');
      error.status = 400; error.code = 'SURVEY_REQUIRED'; throw error;
    }
  }
  catch (error) {
    cleanupUploadedFiles(req.files || []);
    return res.status(error.status || 503).json({ error: error.status === 400 ? error.message : 'Не удалось проверить сохранённый опрос. Повторите отправку.', ...(error.code === 'SURVEY_REQUIRED' ? { code: error.code } : {}) });
  }
  const formListsSnapshot = buildReportFormSnapshot({
    city: normalizedCity, fio: selectedFio, category: categoryValue,
    offlineReason: offlineReasonValue, categoryRule, placementSurvey,
  });
  const createdAt = new Date().toISOString();
  const storedDescription = descriptionWithOfflineReason(descriptionValue, offlineReasonValue, offlineReasonOptions);

  let submissionId = null;
  let saveResult;
  let databaseStorage = false;
  try {
    const earlyPayload = { requestKey: requestKey(body.requestKey), city: normalizedCity, fio: selectedFio, machineNumber: machineNumberValue, category: categoryValue, description: storedDescription, online: onlineValue, formListsSnapshot };
    const replay = !req.attemptChecked && earlyPayload.requestKey && reportFormDb.completedAttempt ? await reportFormDb.completedAttempt(earlyPayload.requestKey, require('../services/reportSubmissionAttempt').requestFingerprint(earlyPayload)) : null;
    if (replay) { cleanupUploadedFiles(req.files || []); void stagedUploads.discard(body.uploadedPhotos || [], requestKey(body.requestKey)); return res.json({ ...replay, city: normalizedCity }); }
    await compressReportPhotos(req.files || []);
    photos = mainPhotos().map(f => `/uploads/report-form/${path.basename(f.path)}`);
    if (surveyPhotos) placementSurvey.photos = {
      ...Object.fromEntries(Object.entries(surveyPhotos.files).filter(([, file]) => file).map(([key, file]) => [key, `/uploads/report-form/${path.basename(file.path)}`])),
      competitorInStationPhoto: surveyPhotos.competitorInStationPhoto
    };
    const payload = { auditCreatedBy: auditUser(req), requestKey: requestKey(body.requestKey), city: normalizedCity, fio: selectedFio, machineNumber: machineNumberValue, category: categoryValue, description: storedDescription, online: onlineValue, photos, formListsSnapshot, createdAt, status: 'new' };
    databaseStorage = await reportFormDb.isReady();
    if (databaseStorage) {
      saveResult = await reportFormDb.saveSubmissionDeduplicated(payload);
    } else {
      saveResult = saveJsonSubmissionDeduplicated(submissionsPath, payload);
    }
    submissionId = saveResult.submissionId;
  } catch (error) {
    cleanupUploadedFiles(req.files || []);
    return res.status(error.status || 500).json({ error: error.status === 400 ? error.message : 'Не удалось сохранить заявку и фотографии. Попробуйте ещё раз.' });
  }

  // The DB transaction records the audit outbox and photo cleanup work. Only
  // durable persistence belongs before confirmation; delivery runs afterwards.
  if (!databaseStorage) await require('../services/reportFormBackground').queueJsonAudit(process.cwd(), {
    city: normalizedCity, fio: selectedFio, category: categoryValue, machineNumber: machineNumberValue, photos, auditCreatedBy: auditUser(req)
  }, saveResult).catch(error => console.error('JSON audit queue:', error.message));
  const backgroundRoot = process.cwd();
  res.once('finish', () => { void require('../services/db').getPool().then(pool => require('../services/reportFormBackground').scheduleReportBackground({ pool, root: backgroundRoot })).catch(error => console.error('Report background:', error.message)); });
  void stagedUploads.discard(body.uploadedPhotos || [], requestKey(body.requestKey));
  res.json({ success:true, city: normalizedCity, submissionId, deduplicated: saveResult.deduplicated, replayed: Boolean(saveResult.replayed) });
}, { requestId: req.requestId, files: (req.files || []).length, bytes: (req.files || []).reduce((sum, file) => sum + Number(file.size || 0), 0) }));


router.get('/public/report-form/status/:id', async (req, res) => {
  const id = Number(req.params.id || 0);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Некорректный номер заявки' });
  const record = await reportFormDb.isReady()
    ? await reportFormDb.getSubmissionById(id)
    : getSubmissions().find((item) => Number(item.id) === id);
  if (!record) return res.status(404).json({ error: 'Заявка не найдена' });
  return res.json({
    success: true,
    submission: {
      id: record.id,
      status: normalizeSubmissionStatus(record.status),
      statusLabel: statusLabel(record.status),
      createdAt: record.createdAt || '',
      city: normalizeReportFormCity(record.city || ''),
      machineNumber: record.machineNumber || '',
      category: record.category || '',
    },
  });
});

router.get('/report-form/statuses', (_req, res) => {
  res.json({ statuses: SUBMISSION_STATUSES.map((value) => ({ value, label: statusLabel(value) })) });
});

router.get('/report-form/statistics', async (req, res) => {
  try {
    const range = statisticsRange(String(req.query.from || ''), String(req.query.to || ''));
    const scopedRequest = { ...req, query: { ...req.query, from: range.from, to: range.to } };
    const result = await listReportFormRows(scopedRequest, { statistics: range });
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    res.set('Cache-Control', 'private, no-store').json({ ...result.statistics, ...reportFormCityMeta(result.filters) });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('Report form statistics:', error.message);
    res.status(503).json({ error: 'Не удалось загрузить статистику. Повторите запрос.' });
  }
});

router.get('/report-form/submissions', async (req,res)=>{
  const { rows, filters, summary, error, status } = await listReportFormRows(req, { includePaging: true });
  if (error) return res.status(status || 400).json({ error });
  const config = await loadConfig();
  const items = rows.map((row) => ({ ...row, city: normalizeReportFormCity(row.city), status: normalizeSubmissionStatus(row.status) }));
  const response = { items, total: summary?.total ?? rows.length, categoryCounts: summary?.categoryCounts, ...reportFormCityMeta(filters), cityStats: { ...reportFormCityStats(rows, config), ...(summary ? { totalVisibleRows: summary.total, visibleRowsByCity: summary.visibleRowsByCity, missingCityRows: summary.missingCityRows } : {}) } };
  if (String(req.query.debugCity || '') === '1') {
    response.cityDebug = {
      enabled: true,
      scope: response.cityScope,
      filter: response.cityFilter,
      diagnostics: buildCityValueDiagnostics(rows, (row) => row.city),
    };
  }
  res.json(response);
});


router.get('/report-form/submissions/:id', async (req, res) => {
  const record = await reportFormDb.isReady() ? await reportFormDb.getSubmissionById(req.params.id) : getSubmissions().find(row => String(row.id) === req.params.id);
  if (!record) return res.status(404).json({ error: 'Заявка не найдена' });
  if (!canAccessCity(req.authUser, normalizeReportFormCity(record.city))) return denyReportCity(req, res, record.city, record.id);
  res.json({ item: record });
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
    const after = await reportFormDb.updateSubmissionStatus(submissionId, nextStatus, { updatedBy: auditUser(req) });
    if (!after) return res.status(404).json({ error: 'Заявка не найдена' });
    await logAudit({ entityType: 'report_form_submission', entityId: submissionId, action: 'status_change', createdBy: auditUser(req), before, after: { ...after, ...reportFormCityMeta({ cityScope: cityScopeForQuery(req.authUser), city: normalizeReportFormCity(after.city) }) } });
    return res.json({ success: true, record: after });
  }

  const rows = getSubmissions();
  const index = rows.findIndex((r) => Number(r.id) === submissionId && !r.deletedAt);
  if (index < 0) return res.status(404).json({ error: 'Заявка не найдена' });
  if (!canAccessCity(req.authUser, normalizeReportFormCity(rows[index].city))) return denyReportCity(req, res, normalizeReportFormCity(rows[index].city), submissionId);
  const before = { ...rows[index], status: normalizeSubmissionStatus(rows[index].status) };
  const previousStatus = normalizeSubmissionStatus(rows[index].status);
  const statusHistory = Array.isArray(rows[index].statusHistory) ? rows[index].statusHistory : [];
  statusHistory.push({ from: previousStatus, to: nextStatus, at: new Date().toISOString(), by: auditUser(req) });
  rows[index] = { ...rows[index], status: nextStatus, statusHistory, updatedAt: new Date().toISOString() };
  writeJson(submissionsPath, rows);
  await logAudit({ entityType: 'report_form_submission', entityId: submissionId, action: 'status_change', createdBy: auditUser(req), before, after: { ...rows[index], ...reportFormCityMeta({ cityScope: cityScopeForQuery(req.authUser), city: normalizeReportFormCity(rows[index].city) }) } });
  return res.json({ success: true, record: rows[index] });
});


router.patch('/report-form/submissions/:id/details', async (req,res)=>{
  const submissionId = Number(req.params.id);
  if (!Number.isFinite(submissionId) || submissionId <= 0) return res.status(400).json({ error: 'Некорректный id' });
  const details = { assignee: String(req.body?.assignee || '').trim(), adminNote: String(req.body?.adminNote || '').trim() };
  const mentionReason = String(req.body?.mentionReason || '').trim();
  if (mentionReason && !details.assignee) return res.status(400).json({ error: 'Укажите ответственного для призыва в Telegram' });
  if (await reportFormDb.isReady()) {
    const before = await reportFormDb.getSubmissionById(submissionId);
    if (!before) return res.status(404).json({ error: 'Заявка не найдена' });
    if (!canAccessCity(req.authUser, normalizeReportFormCity(before.city))) return denyReportCity(req, res, normalizeReportFormCity(before.city), submissionId);
    const updated = await reportFormDb.updateSubmissionDetails(submissionId, details);
    if (!updated) return res.status(404).json({ error: 'Заявка не найдена' });
    await logAudit({ entityType: 'report_form_submission', entityId: submissionId, action: 'update_details', createdBy: auditUser(req), before, after: updated });
    const notification = mentionReason ? await notifyReportFormAssignee(updated, { reason: mentionReason, by: auditUser(req) }) : { skipped: true, reason: 'empty_reason' };
    return res.json({ success: true, item: updated, notification });
  }
  const rows = getSubmissions();
  const target = rows.find((r) => Number(r.id) === submissionId);
  if (!target) return res.status(404).json({ error: 'Заявка не найдена' });
  if (!canAccessCity(req.authUser, normalizeReportFormCity(target.city))) return denyReportCity(req, res, normalizeReportFormCity(target.city), submissionId);
  const before = { ...target };
  target.assignee = details.assignee;
  target.adminNote = details.adminNote;
  target.updatedAt = new Date().toISOString();
  writeJson(submissionsPath, rows);
  await logAudit({ entityType: 'report_form_submission', entityId: submissionId, action: 'update_details', createdBy: auditUser(req), before, after: target });
  const notification = mentionReason ? await notifyReportFormAssignee(target, { reason: mentionReason, by: auditUser(req) }) : { skipped: true, reason: 'empty_reason' };
  return res.json({ success: true, item: target, notification });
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
    res.status(error.status || 500).json({ error: 'Ошибка загрузки конфигурации' });
  }
});
router.put('/report-form/config', async (req,res)=>{
  try {
    const current = await loadConfig();

    const submittedFioByCity = req.body?.fioOptionsByCity && typeof req.body.fioOptionsByCity === 'object' && !Array.isArray(req.body.fioOptionsByCity)
      ? Object.fromEntries(Object.entries(req.body.fioOptionsByCity).map(([city, values]) => [normalizeReportFormCity(city), normalizeFioOptions(values)]))
      : null;
    const submittedFio = Array.isArray(req.body?.fioOptions) ? req.body.fioOptions.map(v => String(v || '').trim()).filter(Boolean) : null;
    const submittedCategories = Array.isArray(req.body?.categoryOptions) ? req.body.categoryOptions.map(v => String(v || '').trim()).filter(Boolean) : null;
    const submittedOfflineReasons = Array.isArray(req.body?.offlineReasonOptions) ? normalizeOfflineReasonOptions(req.body.offlineReasonOptions) : null;
    const submittedCategoryRules = req.body?.categoryRules && typeof req.body.categoryRules === 'object' && !Array.isArray(req.body.categoryRules) ? normalizeCategoryRules(req.body.categoryRules) : null;
    const submittedMaintenance = req.body?.maintenance && typeof req.body.maintenance === 'object' && !Array.isArray(req.body.maintenance) ? normalizeMaintenanceSettings(req.body.maintenance) : null;
    const submittedDisabled = Object.prototype.hasOwnProperty.call(req.body || {}, 'isDisabled') ? Boolean(req.body.isDisabled) : Boolean(current.isDisabled);

    const c = {
      fioOptionsByCity: submittedFioByCity || current.fioOptionsByCity || {},
      fioOptions: submittedFio && submittedFio.length ? submittedFio : (current.fioOptions || []),
      categoryOptions: submittedCategories && submittedCategories.length ? submittedCategories : ensureReportCategoryOptions(current.categoryOptions || ['NRP', 'Другое']),
      offlineReasonOptions: submittedOfflineReasons || current.offlineReasonOptions || DEFAULT_OFFLINE_REASON_OPTIONS,
      categoryRules: submittedCategoryRules || current.categoryRules || DEFAULT_CATEGORY_RULES,
      maintenance: submittedMaintenance || current.maintenance || DEFAULT_MAINTENANCE,
      isDisabled: submittedDisabled,
    };

    const config = await saveConfig(c);
    await logAudit({ entityType: 'report_form_config', entityId: 'config', action: 'update', createdBy: auditUser(req), before: current, after: config });
    res.json({success:true, config});
  } catch (error) {
    res.status(500).json({ error: 'Ошибка сохранения конфигурации' });
  }
});
router.get('/report-form/export.csv', async (req,res)=>{
  const { rows, filters, error, status } = await listReportFormRows(req, { includePaging: false });
  if (error) return res.status(status || 400).json({ error });
  const cityMeta = reportFormCityMeta(filters);
  const config = await loadConfig();
  const cityStats = reportFormCityStats(rows, config);
  const visibleCityCounts = formatCityCounts(cityStats.visibleRowsByCity);
  const cityValueDiagnostics = buildCityValueDiagnostics(rows, (row) => row.city);
  recordCsvUnknownCityRows(cityValueDiagnostics.reasons.unknown_city);
  const appliedCityDirectory = Array.isArray(config.cityDirectory) ? config.cityDirectory.map((city) => city.name).join(' | ') : '';
  await logAudit({ entityType: 'report_form_submission', entityId: 'export.csv', action: 'export_csv', createdBy: auditUser(req), after: { includeDeleted: filters.includeDeleted, status: filters.status, city: filters.city, cityScope: cityMeta.cityScope, cityScopeLabel: cityMeta.cityScopeLabel, cityStats, cityValueDiagnostics, category: filters.category, from: filters.from, to: filters.to, q: filters.q, count: rows.length } });
  const csv = buildCsv(
    ['date','status','assignee','admin_note','status_history','city','applied_city_scope','applied_city_filter','visible_city_counts','missing_city_rows','unknown_city_rows','unknown_fio_cities','applied_city_directory','fio','machine_number','category','online','description','photos','fio_options_snapshot','city_options_snapshot','category_options_snapshot', ...PLACEMENT_SURVEY.questions.map(question => 'survey_' + question.id), 'survey_photo_entrance', 'survey_photo_station', 'survey_photo_competitor', 'survey_competitor_in_station_photo', 'settings_snapshot_version'],
    rows.map(r=>[
      r.createdAt,
      statusLabel(r.status),
      r.assignee || '',
      r.adminNote || '',
      JSON.stringify(r.statusHistory || []),
      normalizeReportFormCity(r.city),
      cityMeta.cityScopeLabel,
      cityMeta.cityFilter,
      visibleCityCounts,
      cityStats.missingCityRows,
      cityValueDiagnostics.reasons.unknown_city,
      cityStats.unknownFioCities.join(' | '),
      appliedCityDirectory,
      r.fio,
      r.machineNumber,
      r.category,
      r.online,
      r.description,
      (r.photos||[]).join(' | '),
      ((r.formListsSnapshot||{}).fioOptions||[]).join(' | '),
      ((r.formListsSnapshot||{}).cityOptions||[]).join(' | '),
      ((r.formListsSnapshot||{}).categoryOptions||[]).join(' | '),
      ...PLACEMENT_SURVEY.questions.map(question => r.formListsSnapshot?.placementSurvey?.responses?.find(answer => answer.id === question.id)?.answerLabel || ''),
      ...['entrance', 'station', 'competitor'].map(key => r.formListsSnapshot?.placementSurvey?.photos?.[key] || ''),
      r.formListsSnapshot?.placementSurvey?.photos?.competitorInStationPhoto === true ? 'Да' : '',
      r.formListsSnapshot?.schemaVersion || 1,
    ])
  );
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.send(csv);
});

router.use((error, req, res, next) => {
  if (!String(req.path || '').startsWith('/public/report-form')) return next(error);
  cleanupUploadedFiles(Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat());
  if (res.headersSent) return next(error);
  console.error('Report form error:', req.requestId || '', error.code || error.message);
  res.status(error.status || 503).json({ error: error.status === 413 ? 'Часть фото превышает допустимый размер.' : 'Сервер временно недоступен. Данные формы можно отправить повторно.' });
});
module.exports = router;

