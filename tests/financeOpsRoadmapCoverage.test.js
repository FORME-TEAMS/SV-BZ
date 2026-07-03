const assert = require('assert');
const fs = require('fs');

const compHtml = fs.readFileSync('public/compensations.html', 'utf8');
const redListHtml = fs.readFileSync('public/red-list.html', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');
const financeContract = fs.readFileSync('tests/financeOpsApi.contract.test.js', 'utf8');
const compSmoke = fs.readFileSync('tests/compensationsFrontend.smoke.test.js', 'utf8');
const redListSmoke = fs.readFileSync('tests/redListFrontend.smoke.test.js', 'utf8');
const compRoute = fs.readFileSync('routes/compensations.js', 'utf8');
const redListRoute = fs.readFileSync('routes/redList.js', 'utf8');

assert.ok(compHtml.includes('salary-table finance-mobile-table'));
assert.ok(redListHtml.includes('finance-mobile-table'));
assert.ok(css.includes('.finance-mobile-table td[data-label]::before'));
assert.ok(compSmoke.includes("assert.ok(!html.includes('onclick='))"));
assert.ok(redListSmoke.includes("assert.ok(!html.includes('.onclick'))"));
assert.ok(compHtml.includes("loadingText: 'Сохраняем...'"));
assert.ok(redListHtml.includes("loadingText: 'Удаляем...'"));
assert.ok(redListHtml.includes('const previous = current.indicator'));
assert.ok(redListHtml.includes('current.indicator = previous'));
assert.ok(financeContract.includes("app.use('/api/red-list'"));
assert.ok(financeContract.includes("app.use('/api/compensations'"));
assert.ok(!financeContract.includes("app.use('/api/consumables'"));
assert.ok(financeContract.includes("assert.ok(auditLogs.some((log) => log.entityType === 'red_list' && log.action === 'indicator_change'))"));
assert.ok(financeContract.includes("assert.ok(auditLogs.some((log) => log.entityType === 'compensation' && log.action === 'delete'))"));
assert.ok(/assert\.match\(res\.headers\.get\('content-disposition'\), \/red-list\\\.csv\/\)/.test(financeContract));
assert.ok(/assert\.match\(res\.headers\.get\('content-disposition'\), \/compensations_2026-05-15\\\.csv\/\)/.test(financeContract));
assert.ok(compHtml.includes('const apiJson = (url, options = {}) => AppRuntime.apiJson(url, options);'));
assert.ok(redListHtml.includes('const withApiAction = (action, options = {}) => AppRuntime.withApiAction(action, options);'));
assert.ok(redListHtml.includes("window.UrlState?.read(['rq','rc','rs','ri'])"));
assert.ok(redListHtml.includes('writeRedListState(ctx)'));
assert.ok(compRoute.includes("res.status(400).json({ error:"));
assert.ok(redListRoute.includes("res.status(400).json({ error:"));

console.log('financeOpsRoadmapCoverage.test.js passed');
