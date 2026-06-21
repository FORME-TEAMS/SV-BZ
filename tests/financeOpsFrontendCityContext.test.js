const assert = require('assert');
const fs = require('fs');

const compensations = fs.readFileSync('public/compensations.html', 'utf8');
const consumables = fs.readFileSync('public/consumables.html', 'utf8');
const redList = fs.readFileSync('public/red-list.html', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

for (const [name, html] of Object.entries({ compensations, consumables, redList })) {
  assert.ok(html.includes('Применённый cityScope'), `${name} should display applied city scope`);
  assert.ok(html.includes('cityScopeLabel'), `${name} should consume cityScopeLabel from meta/API`);
  assert.ok(html.includes('cityFilter'), `${name} should consume cityFilter from meta/API`);
  assert.ok(html.includes('Нет доступных городов для вашего cityScope'), `${name} should render unavailable cityScope empty state`);
  assert.ok(html.includes("Object.prototype.hasOwnProperty.call(meta, 'cities')"), `${name} should preserve empty city list from meta instead of falling back`);
}

assert.ok(compensations.includes('id="cityScopeSummary"'), 'compensations should have city scope summary region');
assert.ok(compensations.includes('Применённый cityScope${data.cityFilter ?'), 'compensations stats should render returned scope/filter');
assert.ok(compensations.includes('Нет компенсаций за выбранный период для города'), 'compensations empty state should mention city context');

assert.ok(consumables.includes('data-city-scope-status'), 'consumables should have city scope status region');
assert.ok(consumables.includes('ctx.els.cityScopeStatus'), 'consumables should wire city scope status element');
assert.ok(consumables.includes('Нет данных по текущим фильтрам для города'), 'consumables empty state should mention city context');

assert.ok(redList.includes('data-city-scope-status'), 'red-list should have city scope status region');
assert.ok(redList.includes('ctx.els.cityScopeStatus'), 'red-list should wire city scope status element');
assert.ok(redList.includes('Нет записей по выбранным фильтрам для города'), 'red-list empty state should mention city context');

assert.match(pkg, /tests\/financeOpsFrontendCityContext\.test\.js/, 'npm test should run finance ops city context frontend regression');

console.log('financeOpsFrontendCityContext.test.js passed');
