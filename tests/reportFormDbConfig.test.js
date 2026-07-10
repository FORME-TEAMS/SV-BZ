const assert = require('assert');
const path = require('path');

const dbPath = path.resolve(__dirname, '../services/db.js');
const reportFormDbPath = path.resolve(__dirname, '../services/reportFormDb.js');

delete require.cache[reportFormDbPath];

const queries = [];
let selectRows = [{
  fio_options_json: JSON.stringify(['Иван Иванов', 'Петр Петров']),
  fio_options_by_city_json: JSON.stringify({ 'Москва': ['Иван Иванов'], 'Санкт-Петербург': ['Петр Петров'] }),
  category_options_json: JSON.stringify(['NRP', 'Другое']),
  config_extra_json: JSON.stringify({ offlineReasonOptions: ['Сломана розетка'], categoryRules: { NRP: { onlineTitle: 'Аппарат в сети?' } }, maintenance: { title: 'Пауза', message: 'Вернемся', until: '2026-07-08T12:00' } }),
  is_disabled: 1,
}];

require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    getPool: async () => ({
      query: async (sql, params = []) => {
        queries.push({ sql, params });
        if (String(sql).includes('SELECT fio_options_json, fio_options_by_city_json, category_options_json')) {
          return [selectRows];
        }
        return [{ affectedRows: 1, insertId: 1 }];
      },
    }),
  },
};

const reportFormDb = require('../services/reportFormDb');

(async () => {
  let config = await reportFormDb.getConfig();
  assert.deepStrictEqual(config.fioOptionsByCity, { 'Москва': ['Иван Иванов'], 'Санкт-Петербург': ['Петр Петров'] });
  assert.deepStrictEqual(config.fioOptions, ['Иван Иванов', 'Петр Петров']);
  assert.deepStrictEqual(config.categoryOptions, ['NRP', 'Другое']);
  assert.strictEqual(config.isDisabled, true);
  assert.deepStrictEqual(config.offlineReasonOptions, ['Сломана розетка']);
  assert.deepStrictEqual(config.categoryRules, { NRP: { onlineTitle: 'Аппарат в сети?' } });
  assert.deepStrictEqual(config.maintenance, { title: 'Пауза', message: 'Вернемся', until: '2026-07-08T12:00' });

  await reportFormDb.saveConfig({
    fioOptions: ['Иван Иванов'],
    fioOptionsByCity: { 'Москва': ['Иван Иванов'], 'Сочи': [] },
    categoryOptions: ['NRP'],
    offlineReasonOptions: ['Закрыто на выходных'],
    categoryRules: { 'Замена СИМ': { onlineTitle: 'СИМ заменена?' } },
    maintenance: { title: 'Техработы', message: 'Скоро вернемся', until: '' },
    isDisabled: false,
  });

  const saveQuery = queries.find((entry) => String(entry.sql).includes('fio_options_by_city_json = VALUES(fio_options_by_city_json)'));
  assert.ok(saveQuery, 'saveConfig must persist fio_options_by_city_json');
  assert.deepStrictEqual(JSON.parse(saveQuery.params[1]), { 'Москва': ['Иван Иванов'], 'Сочи': [] });
  assert.deepStrictEqual(JSON.parse(saveQuery.params[2]), ['NRP']);
  assert.deepStrictEqual(JSON.parse(saveQuery.params[3]).offlineReasonOptions, ['Закрыто на выходных']);
  assert.deepStrictEqual(JSON.parse(saveQuery.params[3]).maintenance, { title: 'Техработы', message: 'Скоро вернемся', until: '' });
  assert.strictEqual(saveQuery.params[4], 0);

  selectRows = [{
    fio_options_json: JSON.stringify(['Legacy User']),
    fio_options_by_city_json: null,
    category_options_json: JSON.stringify(['NRP']),
    config_extra_json: null,
    is_disabled: 0,
  }];
  config = await reportFormDb.getConfig();
  assert.strictEqual(config.fioOptionsByCity, undefined);
  assert.deepStrictEqual(config.fioOptions, ['Legacy User']);

  console.log('reportFormDbConfig.test.js passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
