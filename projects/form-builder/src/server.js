const express = require('express');
const path = require('path');
const { createStorage } = require('./storage');
const { listTemplates, getTemplate } = require('./templates');

const app = express();
const port = Number(process.env.FORM_BUILDER_PORT || 3100);
const storage = createStorage({ dataDir: process.env.FORM_BUILDER_DATA_DIR || path.join(__dirname, '../data') });
const RESPONSE_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RESPONSE_RATE_LIMIT_MAX = 20;
const responseBuckets = new Map();
const adminToken = String(process.env.FORM_BUILDER_ADMIN_TOKEN || '').trim();

function csvEscape(value) {
  const text = Array.isArray(value) ? value.join(' | ') : String(value ?? '');
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function responsesCsv(form, responses) {
  const headers = ['created_at', 'schema_version', ...form.fields.map((field) => field.label)];
  const rows = responses.map((response) => [
    response.createdAt,
    response.schemaVersion || form.schemaVersion || 1,
    ...form.fields.map((field) => response.values?.[field.id] || ''),
  ]);
  return [headers, ...rows].map((row) => row.map(csvEscape).join(';')).join('\n');
}

function adminAudit(action, details = {}) {
  return storage.addAudit(action, details);
}

function requireAdmin(req, res, next) {
  if (!adminToken) return next();
  const header = String(req.headers.authorization || req.headers['x-form-builder-token'] || '').trim();
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : header;
  if (token === adminToken) return next();
  return res.status(401).json({ error: 'Требуется admin token' });
}

function responseRateLimit(req, res, next) {
  const now = Date.now();
  const key = `${req.params.id}:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  const bucket = responseBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    responseBuckets.set(key, { count: 1, resetAt: now + RESPONSE_RATE_LIMIT_WINDOW_MS });
    return next();
  }
  bucket.count += 1;
  if (bucket.count > RESPONSE_RATE_LIMIT_MAX) {
    res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
    return res.status(429).json({ error: 'Слишком много отправок. Попробуйте позже.' });
  }
  return next();
}

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '../public')));

app.get('/health', (_req, res) => res.json({ ok: true, service: 'form-builder' }));
app.get('/api/settings', (_req, res) => {
  res.json({ fieldTypes: ['text', 'textarea', 'number', 'date', 'email', 'phone', 'select', 'radio', 'checkbox'], maxJsonBody: '1mb' });
});

app.get('/api/templates', (_req, res) => res.json({ templates: listTemplates() }));

app.post('/api/templates/:id/forms', requireAdmin, (req, res) => {
  const template = getTemplate(req.params.id);
  if (!template) return res.status(404).json({ error: 'Шаблон не найден' });
  const form = storage.saveForm({ ...template, id: '', isPublished: false });
  return res.json({ success: true, form });
});

app.get('/api/audit', requireAdmin, (req, res) => res.json({ audit: storage.listAudit(req.query.limit) }));

app.get('/api/forms', requireAdmin, (_req, res) => {
  res.json({ forms: storage.listForms() });
});

app.post('/api/forms', requireAdmin, (req, res) => {
  const form = storage.saveForm(req.body || {});
  adminAudit('form_create', { formId: form.id, title: form.title, schemaVersion: form.schemaVersion });
  res.json({ success: true, form });
});

app.get('/api/forms/:id', (req, res) => {
  const form = storage.getForm(req.params.id);
  if (!form) return res.status(404).json({ error: 'Форма не найдена' });
  return res.json({ form });
});

app.put('/api/forms/:id', requireAdmin, (req, res) => {
  const current = storage.getForm(req.params.id);
  if (!current) return res.status(404).json({ error: 'Форма не найдена' });
  const form = storage.saveForm({ ...req.body, id: req.params.id });
  adminAudit('form_update', { formId: form.id, title: form.title, schemaVersion: form.schemaVersion });
  return res.json({ success: true, form });
});

app.delete('/api/forms/:id', requireAdmin, (req, res) => {
  const success = storage.deleteForm(req.params.id);
  if (success) adminAudit('form_delete', { formId: req.params.id });
  res.json({ success });
});

app.post('/api/forms/:id/archive', requireAdmin, (req, res) => {
  const form = storage.archiveForm(req.params.id, req.body?.isArchived !== false);
  if (!form) return res.status(404).json({ error: 'Форма не найдена' });
  adminAudit(form.isArchived ? 'form_archive' : 'form_unarchive', { formId: form.id });
  return res.json({ success: true, form });
});

app.get('/api/forms/:id/stats', requireAdmin, (req, res) => {
  const form = storage.getForm(req.params.id);
  if (!form) return res.status(404).json({ error: 'Форма не найдена' });
  return res.json({ stats: storage.responseStats(req.params.id) });
});

app.post('/api/forms/:id/duplicate', requireAdmin, (req, res) => {
  const form = storage.duplicateForm(req.params.id);
  if (!form) return res.status(404).json({ error: 'Форма не найдена' });
  adminAudit('form_duplicate', { sourceFormId: req.params.id, formId: form.id });
  return res.json({ success: true, form });
});

app.get('/api/forms/:id/export.json', requireAdmin, (req, res) => {
  const bundle = storage.exportBundle(req.params.id);
  if (!bundle) return res.status(404).json({ error: 'Форма не найдена' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.id}_bundle.json"`);
  return res.json(bundle);
});

app.post('/api/forms/import', requireAdmin, (req, res) => {
  const form = storage.importBundle(req.body || {});
  adminAudit('form_import', { formId: form.id, title: form.title });
  return res.json({ success: true, form });
});

app.get('/api/forms/:id/responses', requireAdmin, (req, res) => {
  const form = storage.getForm(req.params.id);
  if (!form) return res.status(404).json({ error: 'Форма не найдена' });
  res.json({ responses: storage.listResponses(req.params.id) });
});

app.post('/api/forms/:id/responses', responseRateLimit, (req, res) => {
  const form = storage.getForm(req.params.id);
  if (!form || !form.isPublished || form.isArchived) return res.status(404).json({ error: 'Форма не опубликована' });
  const result = storage.addResponse(form, req.body?.values || {}, { ip: req.ip });
  if (!result.validation.valid) return res.status(400).json({ error: 'Проверьте обязательные поля', errors: result.validation.errors });
  return res.json({ success: true, response: result.response });
});

app.delete('/api/forms/:id/responses/:responseId', requireAdmin, (req, res) => {
  const success = storage.deleteResponse(req.params.id, req.params.responseId);
  if (success) adminAudit('response_delete', { formId: req.params.id, responseId: req.params.responseId });
  res.json({ success });
});

app.get('/api/forms/:id/responses.csv', requireAdmin, (req, res) => {
  const form = storage.getForm(req.params.id);
  if (!form) return res.status(404).json({ error: 'Форма не найдена' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${form.id}_responses.csv"`);
  return res.send(responsesCsv(form, storage.listResponses(req.params.id)));
});

app.get('/f/:id', (_req, res) => {
  res.sendFile(path.join(__dirname, '../public/app.html'));
});

if (require.main === module) {
  app.listen(port, () => console.log(`Form Builder started: http://localhost:${port}`));
}

module.exports = { app, responsesCsv };
