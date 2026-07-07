const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStorage } = require('../src/storage');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'form-builder-'));
const storage = createStorage({ dataDir: dir });

const form = storage.saveForm({
  title: 'Проверка точки',
  successMessage: 'Принято',
  isPublished: true,
  fields: [
    { id: 'fio', type: 'text', label: 'ФИО', required: true },
    { id: 'status', type: 'select', label: 'Статус', required: true, options: ['Ок', 'Проблема'] },
    { id: 'email', type: 'email', label: 'Email' },
    { id: 'phone', type: 'phone', label: 'Телефон' },
    { id: 'rating', type: 'number', label: 'Оценка', required: true, min: 1, max: 5, helpText: 'От 1 до 5' },
    { id: 'tags', type: 'checkbox', label: 'Теги', options: ['Срочно', 'Фото'] },
  ],
});

assert.strictEqual(form.title, 'Проверка точки');
assert.strictEqual(form.successMessage, 'Принято');
assert.strictEqual(storage.listForms().length, 1);
const auditEntry = storage.addAudit('form_create', { formId: form.id });
assert.strictEqual(auditEntry.action, 'form_create');
assert.strictEqual(storage.listAudit()[0].details.formId, form.id);
assert.strictEqual(storage.getForm(form.id).fields.length, 6);
assert.strictEqual(storage.getForm(form.id).fields.find((field) => field.id === 'rating').helpText, 'От 1 до 5');
assert.strictEqual(form.schemaVersion, 1);

let result = storage.addResponse(form, { fio: '', status: 'Ок' });
assert.strictEqual(result.validation.valid, false);
assert.match(result.validation.errors[0].message, /ФИО/);

result = storage.addResponse(form, { fio: 'Иван Иванов', status: 'Ок', email: 'bad-email', phone: 'abc', rating: 3, tags: ['Срочно'] });
assert.strictEqual(result.validation.valid, false);
assert.ok(result.validation.errors.some((error) => /email/i.test(error.message)));
assert.ok(result.validation.errors.some((error) => /телефон/i.test(error.message)));

result = storage.addResponse(form, { fio: 'Иван Иванов', status: 'Ок', email: 'ivan@example.com', phone: '+7 999 123-45-67', rating: 7, tags: ['Срочно'] });
assert.strictEqual(result.validation.valid, false);
assert.ok(result.validation.errors.some((error) => /не больше 5/.test(error.message)));

result = storage.addResponse(form, { fio: 'Иван Иванов', status: 'Ок', email: 'ivan@example.com', phone: '+7 999 123-45-67', rating: '4,5', tags: ['Срочно'] });
assert.strictEqual(result.validation.valid, true);
assert.strictEqual(storage.listResponses(form.id).length, 1);
assert.strictEqual(storage.listResponses(form.id)[0].schemaVersion, 1);
assert.strictEqual(storage.listResponses(form.id)[0].values.rating, 4.5);
assert.deepStrictEqual(storage.listResponses(form.id)[0].values.tags, ['Срочно']);

const changed = storage.saveForm({ ...storage.getForm(form.id), title: 'Проверка точки v2' });
assert.strictEqual(changed.schemaVersion, 2);
const unchanged = storage.saveForm({ ...changed });
assert.strictEqual(unchanged.schemaVersion, 2);

const copy = storage.duplicateForm(form.id);
assert.ok(copy.id !== form.id);
assert.match(copy.title, /копия/);
assert.strictEqual(copy.isPublished, false);
assert.strictEqual(copy.schemaVersion, 1);
assert.ok(copy.fields[0].id !== form.fields[0].id);

let stats = storage.responseStats(form.id);
assert.strictEqual(stats.totalResponses, 1);
assert.ok(stats.fieldStats.some((field) => field.label === 'Email' && field.fillRate === 100));

const archived = storage.archiveForm(form.id, true);
assert.strictEqual(archived.isArchived, true);
assert.strictEqual(archived.isPublished, false);
storage.archiveForm(form.id, false);

const bundle = storage.exportBundle(form.id);
assert.strictEqual(bundle.form.id, form.id);
assert.strictEqual(bundle.responses.length, 1);
assert.strictEqual(bundle.form.schemaVersion, 2);
const imported = storage.importBundle(bundle);
assert.ok(imported.id !== form.id);
assert.strictEqual(imported.isPublished, false);
assert.strictEqual(storage.listResponses(imported.id).length, 1);

const responseId = storage.listResponses(form.id)[0].id;
assert.strictEqual(storage.deleteResponse(form.id, responseId), true);
assert.strictEqual(storage.listResponses(form.id).length, 0);

console.log('form-builder storage tests passed');
