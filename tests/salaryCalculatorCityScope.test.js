const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { calculateSalary } = require('../services/salaryCalculator');

const file = path.join(os.tmpdir(), `salary-city-${Date.now()}.csv`);
const header = ['ID задачи','ID исполнителя','ФИО исполнителя','ID слота','ID локации','Название','ID вендинга','Тип задачи','Резолюция','Регион','Дата создания','Дата назначения','Итоговый статус','Дата итогового статуса'];
const moscow = ['1','10','Иван Иванов','s1','l1','Точка','1001','NRP','','Москва','2026-05-01T09:00:00+03:00','2026-05-01T09:10:00+03:00','Выполнена','2026-05-01T09:30:00+03:00'];
const spb = ['2','11','Петр Петров','s2','l2','Точка','1002','NRP','','Санкт-Петербург','2026-05-01T09:00:00+03:00','2026-05-01T09:10:00+03:00','Выполнена','2026-05-01T09:30:00+03:00'];
fs.writeFileSync(file, [header, moscow, spb].map((row) => row.join(';')).join('\n'));

(async () => {
  try {
    const { employees, cityStats } = await calculateSalary(file, fs, 30, 'mover', undefined, { allowedCities: ['Москва'] });
    assert.strictEqual(employees.size, 1);
    assert.ok(employees.has('Иван Иванов'));
    assert.strictEqual(cityStats.filteredByCity, 1);
    assert.strictEqual(cityStats.unknownCity, 0);
  } finally {
    fs.rmSync(file, { force: true });
  }
  console.log('salaryCalculatorCityScope.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
