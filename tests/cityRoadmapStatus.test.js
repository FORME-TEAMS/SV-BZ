const assert = require('assert');
const { spawnSync } = require('child_process');

const result = spawnSync(process.execPath, ['scripts/city-roadmap-status.js', '--json'], { encoding: 'utf8' });
assert.strictEqual(result.status, 0, result.stderr || result.stdout);
const status = JSON.parse(result.stdout);
assert.strictEqual(status.totals.total, 22);
assert.strictEqual(status.totals.open, 22);
assert.ok(status.completedBatchTasks >= 110);
assert.ok(status.pSections['P0 — закрыть риски смешивания данных'].openItems.some((item) => item.includes('cityScope')));
assert.ok(status.pSections['P3 — аудит, безопасность и эксплуатация'].openItems.some((item) => item.includes('rollback-план')));

console.log('cityRoadmapStatus.test.js passed');
