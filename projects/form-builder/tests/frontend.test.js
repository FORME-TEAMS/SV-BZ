const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/app.html', 'utf8');

assert.ok(html.includes('data-role="help"'), 'builder should allow help text per field');
assert.ok(html.includes('data-role="number-wrap"'), 'builder should render number constraints editor');
assert.ok(html.includes('data-role="min"'), 'builder should include min value input');
assert.ok(html.includes('data-role="max"'), 'builder should include max value input');
assert.ok(html.includes('function numberAttrs(field)'), 'public form should render number min/max attributes');
assert.ok(html.includes('function help(field)'), 'public form should render help text');
assert.ok(html.includes('field.helpText'), 'draft and public rendering should preserve help text');

console.log('form-builder frontend tests passed');
