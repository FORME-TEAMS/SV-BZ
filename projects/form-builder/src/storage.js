const fs = require('fs');
const path = require('path');

const FIELD_TYPES = new Set(['text', 'textarea', 'number', 'date', 'email', 'phone', 'select', 'radio', 'checkbox']);

function ensureDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_error) {
    return fallback;
  }
}

function writeJson(filePath, value) {
  ensureDir(filePath);
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function createId(prefix = 'item') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeOption(value) {
  return String(value || '').trim();
}

function normalizeField(field = {}, index = 0) {
  const type = FIELD_TYPES.has(String(field.type || '')) ? String(field.type) : 'text';
  const options = Array.isArray(field.options) ? field.options.map(normalizeOption).filter(Boolean) : [];
  const min = Number(field.min);
  const max = Number(field.max);
  return {
    id: String(field.id || createId('field')),
    type,
    label: String(field.label || `Вопрос ${index + 1}`).trim() || `Вопрос ${index + 1}`,
    placeholder: String(field.placeholder || '').trim(),
    helpText: String(field.helpText || '').trim(),
    required: Boolean(field.required),
    options: ['select', 'radio', 'checkbox'].includes(type) ? options : [],
    min: type === 'number' && Number.isFinite(min) ? min : null,
    max: type === 'number' && Number.isFinite(max) ? max : null,
  };
}

function formSchemaSignature(form = {}) {
  return JSON.stringify({
    title: form.title || '',
    description: form.description || '',
    successMessage: form.successMessage || '',
    fields: form.fields || [],
  });
}

function normalizeForm(input = {}) {
  const fields = Array.isArray(input.fields) ? input.fields.map(normalizeField) : [];
  return {
    id: String(input.id || createId('form')),
    title: String(input.title || 'Новая форма').trim() || 'Новая форма',
    description: String(input.description || '').trim(),
    successMessage: String(input.successMessage || 'Спасибо! Ответ отправлен.').trim() || 'Спасибо! Ответ отправлен.',
    isPublished: Boolean(input.isPublished),
    isArchived: Boolean(input.isArchived),
    schemaVersion: Math.max(1, Number(input.schemaVersion || 1) || 1),
    fields,
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function validateResponse(form, values = {}) {
  const errors = [];
  const normalizedValues = {};
  for (const field of form.fields || []) {
    const raw = values[field.id];
    const value = Array.isArray(raw) ? raw.map((item) => String(item ?? '').trim()).filter(Boolean) : String(raw ?? '').trim();
    if (field.required && (Array.isArray(value) ? !value.length : !value)) {
      errors.push({ fieldId: field.id, message: `Заполните поле «${field.label}»` });
    }
    if (field.type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      errors.push({ fieldId: field.id, message: `Некорректный email в поле «${field.label}»` });
    }
    if (field.type === 'phone' && value && !/^\+?[0-9 ()-]{7,20}$/.test(value)) {
      errors.push({ fieldId: field.id, message: `Некорректный телефон в поле «${field.label}»` });
    }
    if (field.type === 'number' && value) {
      const number = Number(String(value).replace(',', '.'));
      if (!Number.isFinite(number)) {
        errors.push({ fieldId: field.id, message: `Некорректное число в поле «${field.label}»` });
      } else {
        if (Number.isFinite(field.min) && number < field.min) errors.push({ fieldId: field.id, message: `Значение поля «${field.label}» должно быть не меньше ${field.min}` });
        if (Number.isFinite(field.max) && number > field.max) errors.push({ fieldId: field.id, message: `Значение поля «${field.label}» должно быть не больше ${field.max}` });
        normalizedValues[field.id] = number;
        continue;
      }
    }
    if (field.type === 'date' && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      errors.push({ fieldId: field.id, message: `Некорректная дата в поле «${field.label}»` });
    }
    if (['select', 'radio'].includes(field.type) && value && field.options.length && !field.options.includes(value)) {
      errors.push({ fieldId: field.id, message: `Некорректное значение поля «${field.label}»` });
    }
    if (field.type === 'checkbox' && Array.isArray(value) && field.options.length) {
      const invalid = value.filter((item) => !field.options.includes(item));
      if (invalid.length) errors.push({ fieldId: field.id, message: `Некорректное значение поля «${field.label}»` });
    }
    normalizedValues[field.id] = value;
  }
  return { valid: errors.length === 0, errors, values: normalizedValues };
}

function createStorage(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, '../data');
  const formsPath = path.join(dataDir, 'forms.json');
  const responsesPath = path.join(dataDir, 'responses.json');
  const auditPath = path.join(dataDir, 'audit.json');

  function listForms() {
    return readJson(formsPath, []);
  }

  function saveForms(forms) {
    writeJson(formsPath, forms);
  }

  function listResponses(formId = '') {
    const responses = readJson(responsesPath, []);
    return formId ? responses.filter((item) => item.formId === formId) : responses;
  }

  function saveResponses(responses) {
    writeJson(responsesPath, responses);
  }

  function listAudit(limit = 200) {
    const rows = readJson(auditPath, []);
    return rows.slice(0, Math.max(1, Math.min(1000, Number(limit) || 200)));
  }

  function addAudit(action, details = {}) {
    const rows = readJson(auditPath, []);
    const entry = { id: createId('audit'), action: String(action || 'unknown'), details, createdAt: new Date().toISOString() };
    rows.unshift(entry);
    writeJson(auditPath, rows.slice(0, 5000));
    return entry;
  }

  return {
    listForms,
    listAudit,
    addAudit,
    getForm(id) {
      return listForms().find((form) => form.id === id) || null;
    },
    saveForm(payload) {
      const forms = listForms();
      const existing = payload.id ? forms.find((form) => form.id === payload.id) : null;
      const form = normalizeForm({ ...existing, ...payload, createdAt: existing?.createdAt || payload.createdAt });
      if (existing) {
        const previous = normalizeForm(existing);
        form.schemaVersion = formSchemaSignature(previous) === formSchemaSignature(form)
          ? Math.max(1, Number(previous.schemaVersion || 1) || 1)
          : Math.max(1, Number(previous.schemaVersion || 1) || 1) + 1;
      }
      const index = forms.findIndex((item) => item.id === form.id);
      if (index >= 0) forms[index] = form;
      else forms.unshift(form);
      saveForms(forms);
      return form;
    },
    deleteForm(id) {
      const forms = listForms();
      const next = forms.filter((form) => form.id !== id);
      saveForms(next);
      return next.length !== forms.length;
    },
    archiveForm(id, isArchived = true) {
      const form = this.getForm(id);
      if (!form) return null;
      return this.saveForm({ ...form, isArchived: Boolean(isArchived), isPublished: isArchived ? false : form.isPublished });
    },
    duplicateForm(id) {
      const source = this.getForm(id);
      if (!source) return null;
      return this.saveForm({
        ...source,
        id: '',
        title: `${source.title} — копия`,
        isPublished: false,
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        fields: (source.fields || []).map((field, index) => normalizeField({ ...field, id: createId('field') }, index)),
      });
    },
    exportBundle(id) {
      const form = this.getForm(id);
      if (!form) return null;
      return { version: 1, exportedAt: new Date().toISOString(), form, responses: listResponses(id) };
    },
    importBundle(bundle = {}) {
      const sourceForm = bundle.form && typeof bundle.form === 'object' ? bundle.form : bundle;
      const form = this.saveForm({ ...sourceForm, id: '', isPublished: false, schemaVersion: 1, createdAt: new Date().toISOString() });
      const importedResponses = Array.isArray(bundle.responses) ? bundle.responses : [];
      if (importedResponses.length) {
        const responses = listResponses();
        const cloned = importedResponses.map((response) => ({
          ...response,
          id: createId('response'),
          formId: form.id,
          createdAt: response.createdAt || new Date().toISOString(),
        }));
        saveResponses([...cloned, ...responses]);
      }
      return form;
    },
    listResponses,
    responseStats(formId) {
      const form = this.getForm(formId);
      const responses = listResponses(formId);
      const fieldStats = (form?.fields || []).map((field) => {
        const filled = responses.filter((response) => {
          const value = response.values?.[field.id];
          return Array.isArray(value) ? value.length > 0 : Boolean(String(value || '').trim());
        }).length;
        return { fieldId: field.id, label: field.label, filled, total: responses.length, fillRate: responses.length ? Math.round((filled / responses.length) * 100) : 0 };
      });
      return {
        formId,
        totalResponses: responses.length,
        lastSubmittedAt: responses[0]?.createdAt || '',
        fieldStats,
      };
    },
    deleteResponse(formId, responseId) {
      const responses = listResponses();
      const next = responses.filter((item) => !(item.formId === formId && item.id === responseId));
      saveResponses(next);
      return next.length !== responses.length;
    },
    addResponse(form, values, meta = {}) {
      const validation = validateResponse(form, values);
      if (!validation.valid) return { validation };
      const responses = listResponses();
      const response = {
        id: createId('response'),
        formId: form.id,
        values: validation.values,
        schemaVersion: Math.max(1, Number(form.schemaVersion || 1) || 1),
        meta,
        createdAt: new Date().toISOString(),
      };
      responses.unshift(response);
      saveResponses(responses);
      return { response, validation };
    },
    validateResponse,
  };
}

module.exports = { FIELD_TYPES, createStorage, normalizeForm, normalizeField, validateResponse, formSchemaSignature };
