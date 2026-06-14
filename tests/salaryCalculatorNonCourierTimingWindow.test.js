const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-non-courier-timing-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const base = ['task', 'executor', 'Иван Иванов', 'slot', 'loc', 'Точка'];
const rows = [
  [...base, '85630', 'Диагностика аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:10:00+03:00', '2026-06-14T11:10:00+03:00', 'Выполнена', '2026-06-14T11:10:00+03:00'],
  [...base, '85630', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:11:00+03:00', '2026-06-14T11:11:00+03:00', 'Выполнена', '2026-06-14T11:11:00+03:00'],
  [...base, '98757', 'NRP', '2', '2', 'N/A', 'Москва', '2026-06-14T11:12:00+03:00', '2026-06-14T11:12:00+03:00', 'Выполнена', '2026-06-14T11:12:00+03:00'],
  [...base, '98757', 'Загрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:13:00+03:00', '2026-06-14T11:13:00+03:00', 'Выполнена', '2026-06-14T11:13:00+03:00'],
  [...base, '90079', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:20:00+03:00', '2026-06-14T11:20:00+03:00', 'Выполнена', '2026-06-14T11:20:00+03:00'],
  [...base, '90079', 'Загрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:21:00+03:00', '2026-06-14T11:21:00+03:00', 'Выполнена', '2026-06-14T11:21:00+03:00']
];
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { employees, cityStats } = await calculateSalary(file, fs, 5, 'general', undefined, { allowedCities: ['Москва'] });
    const employee = employees.get('Иван Иванов');
    assert.ok(employee);
    assert.strictEqual(employee.engineeringOps, 1);
    assert.strictEqual(employee.moverOps, 1);
    assert.strictEqual(employee.courierOps, 3);
    assert.strictEqual(cityStats.duplicateSkipped, 1);
    assert.strictEqual(employee.removedPointsCount, 1);
    const report = generateSalaryReport(employees, ['14.06.2026']);
    assert.strictEqual(report[0]['всего операций'], 5);
    assert.strictEqual(report[0]['удалено дублей'], 1);
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorNonCourierTimingWindow.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
