const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const salarySettingsPath = path.resolve(__dirname, '../services/salarySettings.js');
require.cache[salarySettingsPath] = {
  id: salarySettingsPath,
  filename: salarySettingsPath,
  loaded: true,
  exports: {
    DEFAULT_SALARY_SETTINGS: { engineeringRate: 600, iotRate: 1000, moverRate: 200, courierRate: 85, moverFixedPay: 3000, moverFixedMin: 11, moverFixedMax: 15 },
    normalizeSalarySettings: (settings = {}) => ({ engineeringRate: 600, iotRate: 1000, moverRate: 200, courierRate: 85, moverFixedPay: 3000, moverFixedMin: 11, moverFixedMax: 15, ...settings })
  }
};
const { calculateSalary } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-fraud-window-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const base = ['task', 'executor', 'Иван Иванов', 'slot', 'loc', 'Точка'];
const rows = [
  [...base, '85630', 'Диагностика аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:00:00+03:00', '2026-06-14T11:01:00+03:00', 'Выполнена', '2026-06-14T11:04:00+03:00'],
  [...base, '85630', 'NRP', '2', '2', 'N/A', 'Москва', '2026-06-14T11:10:00+03:00', '2026-06-14T11:11:00+03:00', 'Выполнена', '2026-06-14T11:14:59+03:00'],
  [...base, '98757', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:20:00+03:00', '2026-06-14T11:20:00+03:00', 'Выполнена', '2026-06-14T11:25:00+03:00'],
  [...base, 'Зарядная странция курьеров', 'NRP', '2', '2', 'N/A', 'Москва', '2026-06-14T11:30:00+03:00', '2026-06-14T11:30:00+03:00', 'Выполнена', '2026-06-14T11:31:00+03:00'],
  [...base, 'station@example.com', 'NRP', '2', '2', 'N/A', 'Москва', '2026-06-14T11:40:00+03:00', '2026-06-14T11:40:00+03:00', 'Выполнена', '2026-06-14T11:41:00+03:00']
];
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { cityStats } = await calculateSalary(file, fs, 5, 'general', undefined, { allowedCities: ['Москва'] });
    assert.strictEqual(cityStats.fraud.windowMinutes, 5);
    assert.strictEqual(cityStats.fraud.total, 2);
    assert.strictEqual(cityStats.fraud.machineCount, 1);
    assert.strictEqual(cityStats.fraud.machines[0].machineId, '85630');
    assert.strictEqual(cityStats.fraud.machines[0].count, 2);
    assert.strictEqual(cityStats.fraud.employees.length, 1);
    assert.strictEqual(cityStats.fraud.employees[0].fio, 'Иван Иванов');
    assert.strictEqual(cityStats.fraud.employees[0].total, 2);
    assert.ok(!cityStats.fraud.machines.some((machine) => machine.machineId.includes('@')));
    assert.ok(!cityStats.fraud.machines.some((machine) => machine.machineId === 'Зарядная странция курьеров'));
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorFraudWindow.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
