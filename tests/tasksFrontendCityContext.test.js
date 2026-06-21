const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/tasks.html', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(html.includes('id="taskCityScopeStatus" role="status" aria-live="polite"'), 'tasks page should expose city scope status region');
assert.ok(html.includes('finance-city-scope-muted'), 'tasks city scope region should use shared muted wrapper');
assert.ok(html.includes('function cityScopeBadgeHtml'), 'tasks page should render city scope through shared badge helper');
assert.ok(html.includes('finance-city-scope-badge'), 'tasks badge helper should use shared badge class');
assert.ok(html.includes('taskCityMeta={ cityScopeLabel:'), 'tasks page should keep city meta state');
assert.ok(html.includes('function renderTaskCityScopeStatus()'), 'tasks page should centralize city scope status rendering');
assert.ok(html.includes('taskCityMeta={cityScope:Array.isArray(json.cityScope)'), 'tasks meta loader should read cityScope from API');
assert.ok(html.includes('cityScopeLabel:json.cityScopeLabel'), 'tasks meta loader should read cityScopeLabel from API');
assert.ok(html.includes('cityFilter:json.cityFilter'), 'tasks meta loader should read cityFilter from API');
assert.ok(html.includes('Нет задач по текущим фильтрам для города'), 'tasks empty state should include city context');
assert.ok(html.includes('renderTaskCityScopeStatus();\n  window.open'), 'tasks export should refresh visible city scope before opening CSV');

assert.ok(html.includes('id="taskImportCityScopeStatus" role="status" aria-live="polite"'), 'tasks import block should expose city scope status region');
assert.ok(html.includes('taskImportCityScopeStatus'), 'tasks import status should be wired in ids');
assert.ok(html.includes('function renderTaskImportCityScopeStatus()'), 'tasks page should render import city scope separately');
assert.ok(html.includes('renderTaskImportCityScopeStatus();'), 'tasks page should refresh import city scope from preview/meta flows');
assert.ok(html.includes("el.importCity.addEventListener('change',()=>renderTaskImportCityScopeStatus());"), 'tasks import city change should refresh city scope status');
assert.match(pkg, /tests\/tasksFrontendCityContext\.test\.js/, 'npm test should run tasks frontend city context regression');

console.log('tasksFrontendCityContext.test.js passed');
