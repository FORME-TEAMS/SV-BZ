const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { calculateSalary, generateSalaryReport } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-general-export-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const base = ['task', 'executor', 'Лев Колесниченко', 'slot', 'loc', 'Правда Кофе'];
const rows = [
  [...base, '84024', 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', '2026-06-14T11:45:25+03:00', '2026-06-14T11:45:25+03:00', 'Выполнена', '2026-06-14T11:45:45+03:00'],
  [...base, '83883', 'Загрузка аппарата', '9', '9', 'N/A', 'Москва', '2026-06-14T11:41:10+03:00', '2026-06-14T11:41:56+03:00', 'Выполнена', '2026-06-14T11:42:24+03:00'],
  [...base, '78159', 'Поиск зарядки', '0', '0', 'Зарядка найдена и исправна', 'Москва', '2026-06-14T10:49:51+03:00', '2026-06-14T11:38:48+03:00', 'Выполнена', '2026-06-14T11:41:11+03:00'],
  [...base, '51179', 'Диагностика зарядки', '0', '0', 'Требуется ремонт', 'Москва', '2026-06-14T03:03:36+03:00', '2026-06-14T11:13:57+03:00', 'Выполнена', '2026-06-14T11:18:56+03:00'],
  [...base, '84024', 'Загрузка аппарата', '2', '0', 'N/A', 'Москва', '2026-06-13T20:30:28+03:00', '2026-06-14T10:49:00+03:00', 'Прервана', '2026-06-14T10:49:10+03:00']
];
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { employees, cityStats } = await calculateSalary(file, fs, 30, 'general', undefined, { allowedCities: ['Москва'] });
    assert.strictEqual(employees.size, 1);
    assert.strictEqual(cityStats.filteredByCity, 0);
    const employee = employees.get('Лев Колесниченко');
    assert.ok(employee);
    assert.strictEqual(employee.courierOps, 2);
    assert.strictEqual(employee.moverOps, 2);
    assert.strictEqual(employee.engineeringOps, 0);
    assert.strictEqual(employee.iotOps, 0);
    assert.strictEqual(employee.totalSum, 570);
    assert.strictEqual(cityStats.duplicateSkipped, 0);
    const daily = employee.dailyData.get('14.06.2026');
    assert.ok(daily);
    assert.strictEqual(daily.removedPointsCount, 0);
    assert.strictEqual(employee.removedPointsCount, 0);
    const report = generateSalaryReport(employees, ['14.06.2026']);
    assert.strictEqual(report[0]['удалено дублей'], 0);
    assert.ok(report[0]['14.06.2026'].startsWith('4 (570₽)'));
    assert.strictEqual(report[0]['первая точка'], '11:18');
    assert.strictEqual(report[0]['последняя точка'], '11:45');
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorGeneralExport.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
