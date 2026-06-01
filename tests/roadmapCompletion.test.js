const assert = require('assert');
const fs = require('fs');

const roadmap = fs.readFileSync('docs/project-roadmap-2026-05-no-heatmap.md', 'utf8');
const mobileChecklist = fs.readFileSync('docs/mobile-ux-checklist.md', 'utf8');
const packageJson = fs.readFileSync('package.json', 'utf8');

assert.ok(roadmap.includes('Статус: roadmap закрыта 2026-05-16'));
assert.ok(roadmap.includes('Все 5 проходов по 10 пунктов закрыты'));
assert.ok(roadmap.includes('Следующие улучшения нужно оформлять новой дорожной картой'));

const plannedWork = roadmap.slice(roadmap.indexOf('### Итерация 1.1'));
const openCheckboxes = plannedWork.split('\n').filter((line) => /^\d+\. \[ \]/.test(line.trim()));
assert.deepStrictEqual(openCheckboxes, []);

const numberedWorkWithoutDone = plannedWork
  .split('\n')
  .filter((line) => /^\d+\. /.test(line.trim()) && !/^\d+\. \[x\]/.test(line.trim()));
assert.deepStrictEqual(numberedWorkWithoutDone, []);

const completedSlices = [
  'Итерация 1.1 — UI-события и состояния',
  'Итерация 4.2 — Compensations/consumables/red-list',
  'Итерация 5.1 — Public form hardening',
  'Этап 6 — Security и доступы',
  'Этап 7 — Observability и эксплуатация',
];
for (const slice of completedSlices) {
  assert.ok(roadmap.includes(slice), `missing completed slice ${slice}`);
}

assert.ok(mobileChecklist.includes('- [x] Header + sidebar controls'));
assert.ok(mobileChecklist.includes('2026-05-16 frontend hardening closure'));
assert.ok(packageJson.includes('node tests/roadmapCompletion.test.js'));

console.log('roadmapCompletion.test.js passed');
