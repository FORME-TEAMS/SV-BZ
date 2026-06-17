const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  defaultStreetWorkerMachines,
  decorateStreetWorkerMachines,
  machineStatusKind,
  DEFAULT_STREET_WORKER_MACHINES_BY_CITY,
  buildStreetWorkersCsv
} = require('../services/streetWorkersService');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'street-workers-service-'));
fs.writeFileSync(path.join(dir, 'vendings.csv'), [
  'DisplayNumber;PlaceName;Address;Status;LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount',
  '97896;Парк Горького;Москва, Крымский Вал;ok;55.729;37.603;48;12',
  '91428;ВДНХ;Москва, проспект Мира;not_responding;55.829;37.633;24;0'
].join('\n'));

assert.strictEqual(DEFAULT_STREET_WORKER_MACHINES_BY_CITY['Москва'].length, 21);
assert.ok(defaultStreetWorkerMachines('Москва').includes('97896'));
assert.strictEqual(machineStatusKind('ok'), 'online');
assert.strictEqual(machineStatusKind('not_responding'), 'offline');

const view = decorateStreetWorkerMachines(['97896', '91428', '99999'], { dataDir: dir, city: 'Москва' });
assert.strictEqual(view.vendingsFile, 'vendings.csv');
assert.strictEqual(view.stats.total, 3);
assert.strictEqual(view.stats.online, 1);
assert.strictEqual(view.stats.offline, 1);
assert.strictEqual(view.stats.missing, 1);
assert.strictEqual(view.machines[0].placeName, 'Парк Горького');
assert.strictEqual(view.machines[1].statusLabel, 'Нет в сети');
assert.strictEqual(view.machines[2].statusLabel, 'Нет в vendings');

const csv = buildStreetWorkersCsv(view, { cityScopeLabel: 'Москва', cityFilter: 'Москва' });
assert.ok(csv.includes('applied_city_scope;applied_city_filter;city;display_number'));
assert.ok(csv.includes('Москва;Москва;Москва;97896;В сети'));
assert.ok(csv.includes('Нет в vendings'));

console.log('streetWorkersService.test.js passed');
