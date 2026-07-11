const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-employee-timing-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const fio = 'Лев Колесниченко';
const dates = [
  '2026-06-14T11:45:45+03:00',
  '2026-06-14T11:45:16+03:00',
  '2026-06-14T11:44:25+03:00',
  '2026-06-14T11:43:58+03:00',
  '2026-06-14T11:43:31+03:00',
  '2026-06-14T11:42:52+03:00',
  '2026-06-14T11:42:24+03:00',
  '2026-06-14T11:23:01+03:00',
  '2026-06-14T11:22:31+03:00',
  '2026-06-14T11:21:27+03:00',
  '2026-06-14T11:20:43+03:00'
];
const rows = dates.map((date, index) => [
  `task-${index}`,
  'executor',
  fio,
  'slot',
  `loc-${index}`,
  `Точка ${index}`,
  String(90000 + index),
  'Выгрузка аппарата',
  '2',
  '2',
  'N/A',
  'Москва',
  date,
  date,
  'Выполнена',
  date
]);
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { employees, cityStats } = await calculateSalary(file, fs, 5, 'general', undefined, { allowedCities: ['Москва'] });
    const employee = employees.get(fio);
    assert.ok(employee);
    assert.strictEqual(employee.courierOps, 11);
    assert.strictEqual(employee.totalSum, 11 * 85);
    assert.strictEqual(cityStats.duplicateSkipped, 0);
    const daily = employee.dailyData.get('14.06.2026');
    assert.ok(daily);
    assert.strictEqual(daily.removedPointsCount, 0);
    assert.strictEqual(employee.removedPointsCount, 0);
    const report = generateSalaryReport(employees, ['14.06.2026']);
    assert.strictEqual(report[0]['удалено дублей'], 0);
    assert.ok(report[0]['14.06.2026'].startsWith('11 (935₽)'));
    assert.strictEqual(report[0]['первая точка'], '11:20');
    assert.strictEqual(report[0]['последняя точка'], '11:45');
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorEmployeeTimingWindow.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
