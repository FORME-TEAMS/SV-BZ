const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const salarySettingsPath = require.resolve('../services/salarySettings');
require.cache[salarySettingsPath] = {
  id: salarySettingsPath,
  filename: salarySettingsPath,
  loaded: true,
  exports: {
    DEFAULT_SALARY_SETTINGS: { engineeringRate: 200, iotRate: 120, moverRate: 100, courierRate: 85, moverFixedMin: 4, moverFixedMax: 8, moverFixedPay: 1000 },
    normalizeSalarySettings: (settings = {}) => ({ engineeringRate: 200, iotRate: 120, moverRate: 100, courierRate: 85, moverFixedMin: 4, moverFixedMax: 8, moverFixedPay: 1000, ...settings })
  }
};
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-point-timing-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const base = ['task', 'executor', 'Тест Тест', 'slot', 'loc', 'Точка'];
const rows = [
  [...base, '1001', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T10:00:00+03:00', '2026-06-14T10:00:00+03:00', 'Выполнена', '2026-06-14T10:00:00+03:00'],
  [...base, '1002', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:00:00+03:00', '2026-06-14T11:00:00+03:00', 'Выполнена', '2026-06-14T11:00:00+03:00'],
  [...base, '1003', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T13:30:00+03:00', '2026-06-14T13:30:00+03:00', 'Выполнена', '2026-06-14T13:30:00+03:00']
];
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { employees } = await calculateSalary(file, fs, 30, 'general', undefined, { allowedCities: ['Москва'] });
    const employee = employees.get('Тест Тест');
    assert.ok(employee);
    assert.strictEqual(employee.firstPointAt, '10:00');
    assert.strictEqual(employee.lastPointAt, '13:30');
    assert.strictEqual(employee.longPointGaps, '14.06.2026: 11:00–13:30 (2ч 30м)');
    const daily = employee.dailyData.get('14.06.2026');
    assert.strictEqual(daily.firstPointAt, '10:00');
    assert.strictEqual(daily.lastPointAt, '13:30');
    assert.strictEqual(daily.longPointGaps, '11:00–13:30 (2ч 30м)');
    const report = generateSalaryReport(employees, ['14.06.2026']);
    assert.strictEqual(report[0]['первая точка'], '10:00');
    assert.strictEqual(report[0]['последняя точка'], '13:30');
    assert.strictEqual(report[0]['промежутки между точками более 2 часов'], '14.06.2026: 11:00–13:30 (2ч 30м)');
    assert.ok(report[0]['14.06.2026'].includes('>2ч: 11:00–13:30 (2ч 30м)'));
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorPointTiming.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
