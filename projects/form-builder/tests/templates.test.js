const assert = require('assert');
const { listTemplates, getTemplate } = require('../src/templates');

const templates = listTemplates();
assert.ok(templates.length >= 3);
assert.ok(templates.some((template) => template.id === 'maintenance_request'));
assert.ok(templates.some((template) => template.fields.some((field) => field.type === 'phone')));
assert.ok(templates.some((template) => template.fields.some((field) => field.type === 'email')));

const nrp = getTemplate('nrp_check');
assert.strictEqual(nrp.title, 'Проверка NRP');
assert.ok(nrp.fields.some((field) => field.options?.includes('Отключили люди')));

const cloned = listTemplates()[0];
cloned.fields[0].label = 'changed';
assert.notStrictEqual(getTemplate(cloned.id).fields[0].label, 'changed');

console.log('form-builder template tests passed');
