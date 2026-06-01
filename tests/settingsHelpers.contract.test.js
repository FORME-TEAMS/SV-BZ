const assert = require('assert');
const fs = require('fs');

const js = fs.readFileSync('public/settings.js', 'utf8');

assert.ok(js.includes('const byId = (id) => document.getElementById(id);'));
assert.ok(js.includes('function setMessage(text, type = \'\')'));
assert.ok(js.includes('function setAccessMessage(text, type = \'\')'));
assert.ok(js.includes("const me = await apiJson('/api/me').catch(() => ({ user: null }));"));
assert.ok(js.includes("setAccessMessage('');"));

console.log('settingsHelpers.contract.test.js passed');
