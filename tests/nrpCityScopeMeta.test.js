const assert = require('assert');
const fs = require('fs');

const route = fs.readFileSync('routes/nrp.js', 'utf8');
const service = fs.readFileSync('services/nrpService.js', 'utf8');
const html = fs.readFileSync('public/nrp.html', 'utf8');
const js = fs.readFileSync('public/nrp.js', 'utf8');
const salary = fs.readFileSync('public/salary.js', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert.ok(route.includes('function nrpCityMeta'), 'NRP route should centralize city meta');
assert.ok(route.includes('...nrpCityMeta(req, cityScope, req.query)'), 'NRP list responses should include city meta');
assert.ok(route.includes('const cityMeta = nrpCityMeta(req, cityScope, req.query);'), 'NRP download should compute city meta');
assert.ok(route.includes('toCsv(filtered, cityMeta)'), 'NRP download should pass city meta to CSV');
assert.ok(service.includes("['appliedCityScope', 'applied_city_scope']"), 'NRP CSV should support applied scope header');
assert.ok(service.includes("['appliedCityFilter', 'applied_city_filter']"), 'NRP CSV should support applied filter header');
assert.ok(html.includes('nrpCityScopeStatusDesktop'), 'NRP desktop should show city scope badge region');
assert.ok(html.includes('nrpCityScopeStatusMobile'), 'NRP mobile should show city scope badge region');
assert.ok(js.includes('let nrpCityMeta'), 'NRP frontend should keep city meta state');
assert.ok(js.includes('function renderNrpCityScopeStatus'), 'NRP frontend should centralize city meta rendering');
assert.ok(js.includes('cityScopeBadgeHtml'), 'NRP frontend should render city scope badge');
assert.ok(js.includes('data.cityScopeLabel'), 'NRP frontend should read API cityScopeLabel');
assert.ok(js.includes('data.cityFilter'), 'NRP frontend should read API cityFilter');
assert.ok(js.includes('для франшизы: ${window.Franchisees.label(nrpCityMeta.cityFilter'), 'NRP empty state should include city context');
assert.ok(js.includes('function renderNrpForbiddenCityMessage'), 'NRP frontend should render forbidden city messages');
assert.ok(js.includes('Нет доступа к франшизе NRP'), 'NRP forbidden city message should be user-facing');
assert.ok(js.includes('finance-empty-city-scope'), 'NRP forbidden city message should use shared empty-state style');
assert.ok(salary.includes('function cityScopeBadgeHtml'), 'Salary should use city scope badge helper');
assert.ok(salary.includes('finance-city-scope-badge'), 'Salary should render city scope badge');
assert.match(pkg, /tests\/nrpCityScopeMeta\.test\.js/, 'npm test should run NRP city scope regression');

console.log('nrpCityScopeMeta.test.js passed');

