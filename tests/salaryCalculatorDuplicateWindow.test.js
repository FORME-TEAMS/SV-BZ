const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-duplicates-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const base = ['task', 'executor', 'Лев Колесниченко', 'slot', 'loc', 'Правда Кофе'];
const rows = [
  [...base, '84024', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:45:25+03:00', '2026-06-14T11:45:25+03:00', 'Выполнена', '2026-06-14T11:45:45+03:00'],
  [...base, '84024', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:44:44+03:00', '2026-06-14T11:44:45+03:00', 'Выполнена', '2026-06-14T11:45:16+03:00'],
  [...base, '84024', 'Загрузка аппарата', '9', '9', 'N/A', 'Москва', '2026-06-14T11:39:10+03:00', '2026-06-14T11:41:56+03:00', 'Выполнена', '2026-06-14T11:42:24+03:00'],
  [...base, '83883', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:22:39+03:00', '2026-06-14T11:22:39+03:00', 'Выполнена', '2026-06-14T11:23:01+03:00']
];
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { employees, cityStats } = await calculateSalary(file, fs, 5, 'general', undefined, { allowedCities: ['Москва'] });
    const employee = employees.get('Лев Колесниченко');
    assert.ok(employee);
    assert.strictEqual(employee.courierOps, 2);
    assert.strictEqual(employee.totalSum, 2 * 85);
    assert.strictEqual(cityStats.duplicateSkipped, 2);
    assert.strictEqual(cityStats.duplicateWindowMinutes, 5);
    const daily = employee.dailyData.get('14.06.2026');
    assert.ok(daily);
    assert.strictEqual(daily.removedPointsCount, 2);
    assert.strictEqual(employee.removedPointsCount, 2);
    const report = generateSalaryReport(employees, ['14.06.2026']);
    assert.strictEqual(report[0]['удалено дублей'], 2);
    assert.ok(report[0]['14.06.2026'].startsWith('2 (170₽)'));
    assert.strictEqual(report[0]['первая точка'], '11:23');
    assert.strictEqual(report[0]['последняя точка'], '11:45');
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorDuplicateWindow.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
