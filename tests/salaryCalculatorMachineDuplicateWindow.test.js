const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { calculateSalary } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-machine-duplicates-${Date.now()}.csv`);
const header = [
  'ID задачи', 'ID исполнителя', 'ФИО исполнителя', 'ID слота', 'ID локации', 'Название локации',
  'ID вендинга', 'Тип задачи', 'Выдать/Сдать (план)', 'Выдать/Сдать (факт)', 'Резолюция',
  'Название региона', 'Дата создания', 'Дата назначения', 'Итоговый статус', 'Дата итогового статуса'
];
const base = ['task', 'executor', 'Иван Иванов', 'slot', 'loc', 'Точка'];
const machineIds = ['85630', '98757', '85630', '86097', '90079'];
const rows = machineIds.map((machineId, index) => {
  const minute = String(10 + index).padStart(2, '0');
  const date = `2026-06-14T11:${minute}:00+03:00`;
  return [...base, machineId, 'Выгрузка аппарата', '2', '2', 'N/A', 'Москва', date, date, 'Выполнена', date];
});
fs.writeFileSync(file, [header, ...rows].map((row) => row.join('\t')).join('\n'));

(async () => {
  try {
    const { employees, cityStats } = await calculateSalary(file, fs, 5, 'general', undefined, { allowedCities: ['Москва'] });
    const employee = employees.get('Иван Иванов');
    assert.ok(employee);
    assert.strictEqual(employee.courierOps, 4);
    assert.strictEqual(cityStats.duplicateSkipped, 1);
    assert.strictEqual(employee.removedPointsCount, 1);
    const daily = employee.dailyData.get('14.06.2026');
    assert.ok(daily);
    assert.strictEqual(daily.removedPointsCount, 1);
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorMachineDuplicateWindow.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
