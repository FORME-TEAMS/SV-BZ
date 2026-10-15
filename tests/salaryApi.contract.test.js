const assert = require('assert');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { getObservabilitySnapshot } = require('../services/observability');

const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const salaryCalculatorPath = path.resolve(__dirname, '../services/salaryCalculator.js');
const auditLogs = [];
let calculateCalls = 0;
require.cache[auditServicePath] = {
  id: auditServicePath,
  filename: auditServicePath,
  loaded: true,
  exports: { logAudit: async (record) => { auditLogs.push(record); return true; } }
};
require.cache[salaryCalculatorPath] = {
  id: salaryCalculatorPath,
  filename: salaryCalculatorPath,
  loaded: true,
  exports: {
    calculateSalary: async () => { calculateCalls += 1; return { employees: new Map(), visits: [], cityStats: {} }; },
    generateSalaryReport: () => []
  }
};

const salaryRouter = require('../routes/salary');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.authUser = { login: 'salary-manager', role: 'manager', cityScope: ['Москва'] };
    next();
  });
  app.use('/api/salary', salaryRouter);
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    let response = await fetch(`${baseUrl}/api/salary/upload`, { method: 'POST' });
    let data = await response.json();
    assert.strictEqual(response.status, 500);
    assert.strictEqual(data.success, false);
    assert.match(data.error, /Файл не загружен/);

    response = await fetch(`${baseUrl}/api/salary/download/missing-file.csv`);
    assert.strictEqual(response.status, 404);

    response = await fetch(`${baseUrl}/api/salary/template.csv`);
    assert.strictEqual(response.status, 200);
    assert.match(await response.text(), /ФИО исполнителя/);
    assert.ok(auditLogs.some((log) => log.entityType === 'salary' && log.action === 'template_download'));

    const uploadsDir = path.resolve(__dirname, '../uploads');
    const uploadsBefore = new Set(fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : []);
    const form = new FormData();
    form.append('city', 'Санкт-Петербург');
    form.append('fileType', 'general');
    form.append('file', new Blob(['Регион,ФИО исполнителя\nСанкт-Петербург,Чужой'], { type: 'text/csv' }), 'salary.csv');
    response = await fetch(`${baseUrl}/api/salary/upload`, { method: 'POST', body: form });
    data = await response.json();
    assert.strictEqual(response.status, 403);
    assert.match(data.error, /Нет доступа к франшизе/);
    assert.strictEqual(calculateCalls, 0);
    assert.strictEqual(getObservabilitySnapshot().cityScopeDeniedByTarget['salary|/upload|Санкт-Петербург'], 1);
    const uploadsAfter = fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir) : [];
    assert.deepStrictEqual(uploadsAfter.filter((name) => !uploadsBefore.has(name)), []);

    assert.strictEqual(salaryRouter.MAX_SALARY_UPLOAD_SIZE, 20 * 1024 * 1024);
  } finally {
    server.close();
  }
  console.log('salaryApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
