const assert = require('assert');
const express = require('express');
const path = require('path');

const auditServicePath = path.resolve(__dirname, '../services/auditService.js');
const auditLogs = [];
require.cache[auditServicePath] = {
  id: auditServicePath,
  filename: auditServicePath,
  loaded: true,
  exports: { logAudit: async (record) => { auditLogs.push(record); return true; } }
};

const salaryRouter = require('../routes/salary');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

(async () => {
  const app = express();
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

    assert.strictEqual(salaryRouter.MAX_SALARY_UPLOAD_SIZE, 20 * 1024 * 1024);
  } finally {
    server.close();
  }
  console.log('salaryApi.contract.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
