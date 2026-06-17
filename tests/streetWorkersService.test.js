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
  'DisplayNumber;PlaceName;Address;Status;LocationLatitude;LocationLongitude;CellsTotal;FreeCellsCount;Disconnections;UpdatedAt',
  '97896;Парк Горького;Москва, Крымский Вал;ok;55.729;37.603;48;12;[];2026-06-16T10:00:00+03:00',
  '91428;ВДНХ;Москва, проспект Мира;not_responding;55.829;37.633;24;0;"[{""disconnection_time"":""2026-06-16T07:00:00+03:00""}]";2026-06-16T08:00:00+03:00'
].join('\n'));

assert.strictEqual(DEFAULT_STREET_WORKER_MACHINES_BY_CITY['Москва'].length, 21);
assert.ok(defaultStreetWorkerMachines('Москва').includes('97896'));
assert.strictEqual(machineStatusKind('ok'), 'online');
assert.strictEqual(machineStatusKind('not_responding'), 'offline');

const view = decorateStreetWorkerMachines(['97896', '91428', '99999'], { dataDir: dir, city: 'Москва', now: Date.parse('2026-06-16T10:30:00+03:00') });
assert.strictEqual(view.vendingsFile, 'vendings.csv');
assert.strictEqual(view.stats.total, 3);
assert.strictEqual(view.stats.online, 1);
assert.strictEqual(view.stats.offline, 1);
assert.strictEqual(view.stats.missing, 1);
assert.strictEqual(view.machines[0].placeName, 'Парк Горького');
assert.strictEqual(view.machines[1].statusLabel, 'Нет в сети');
assert.strictEqual(view.machines[2].statusLabel, 'Нет в vendings');
assert.strictEqual(view.machines[1].offlineSince, '2026-06-16T07:00:00+03:00');
assert.strictEqual(view.machines[1].offlineDurationLabel, '3 ч 30 мин');

const csv = buildStreetWorkersCsv(view, { cityScopeLabel: 'Москва', cityFilter: 'Москва' });
assert.ok(csv.includes('applied_city_scope;applied_city_filter;city;display_number'));
assert.ok(csv.includes('offline_since;offline_duration'));
assert.ok(csv.includes('Москва;Москва;Москва;97896;В сети'));
assert.ok(csv.includes('2026-06-16T07:00:00+03:00;3 ч 30 мин'));
assert.ok(csv.includes('Нет в vendings'));

console.log('streetWorkersService.test.js passed');
