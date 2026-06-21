const assert = require('assert');
const fs = require('fs');

const css = fs.readFileSync('public/style.css', 'utf8');
const compensations = fs.readFileSync('public/compensations.html', 'utf8');
const consumables = fs.readFileSync('public/consumables.html', 'utf8');
const redList = fs.readFileSync('public/red-list.html', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(css.includes('.finance-city-scope-badge'), 'shared city scope badge style should exist');
assert.ok(css.includes('.finance-city-scope-badge::before'), 'badge should have visual city icon marker');
assert.ok(css.includes('@media(max-width:768px){.finance-city-scope-badge'), 'badge should have mobile layout styling');
assert.ok(css.includes('.finance-city-scope-muted'), 'shared muted helper style should exist');
assert.ok(css.includes('.finance-empty-city-scope'), 'shared unavailable cityScope empty-state style should exist');

for (const [name, html] of Object.entries({ compensations, consumables, redList })) {
  assert.ok(html.includes('function cityScopeBadgeHtml'), `${name} should render city scope through badge helper`);
  assert.ok(html.includes('function cityScopeUnavailableHtml'), `${name} should render unavailable cityScope helper`);
  assert.ok(html.includes('finance-city-scope-badge'), `${name} should use badge class`);
  assert.ok(html.includes('finance-city-scope-muted'), `${name} should use muted wrapper class`);
  assert.ok(html.includes('.innerHTML = cityScopeBadgeHtml'), `${name} should render escaped badge HTML`);
}

assert.match(pkg, /tests\/financeOpsCityScopeBadgeStyle\.test\.js/, 'npm test should run finance ops city scope badge regression');

console.log('financeOpsCityScopeBadgeStyle.test.js passed');
