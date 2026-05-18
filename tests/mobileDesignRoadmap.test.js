const assert = require('assert');
const fs = require('fs');

const roadmapPath = 'docs/mobile-design-roadmap-2026-05.md';
const roadmap = fs.readFileSync(roadmapPath, 'utf8');
const closedRoadmap = fs.readFileSync('docs/project-roadmap-2026-05-no-heatmap.md', 'utf8');

assert.ok(roadmap.includes('# Дорожная карта мобильного дизайна проекта'));
assert.ok(roadmap.includes('Этап 1 — Расписание mobile redesign'));
assert.ok(roadmap.includes('Ближайшие 10 задач'));
assert.ok(roadmap.includes('Не входит'));
assert.ok(roadmap.includes('Тепловая карта'));
assert.ok(roadmap.includes('public/heatmap.html'));
assert.ok(roadmap.includes('sticky week rail'));
assert.ok(roadmap.includes('360×800'));
assert.ok(roadmap.includes('npm test'));
assert.ok(roadmap.includes('Heatmap-файлы не изменены'));
assert.ok(roadmap.includes('Как работать с этой картой'));
assert.ok(roadmap.includes('Карта этапов и ожидаемые результаты'));
assert.ok(roadmap.includes('Этап 0 — Инвентаризация и подготовка'));
assert.ok(roadmap.includes('Этап 6 — Пост-релизная стабилизация'));
assert.ok(roadmap.includes('Критерий перехода дальше'));
assert.ok(roadmap.includes('Работать всегда итерациями по 10 пунктов'));
assert.ok(roadmap.includes('текущая десятка'));
assert.ok(roadmap.includes('post-release') || roadmap.includes('Пост-релизная'));
assert.ok(closedRoadmap.includes('docs/mobile-design-roadmap-2026-05.md'));

const stageHeadings = roadmap.match(/^## Этап \d+ — /gm) || [];
assert.strictEqual(stageHeadings.length, 7);

const stageSections = roadmap.split(/(?=^## Этап \d+ — )/m).slice(1);
for (const section of stageSections) {
  const stageTitle = section.split('\n')[0];
  const stageBody = section.split(/(?=^## )/m)[0];
  const stageTasks = stageBody.split('\n').filter((line) => /^\d+\. \[[ x]\]/.test(line.trim()));
  assert.strictEqual(stageTasks.length, 10, `${stageTitle} should contain exactly 10 checklist tasks`);
}

const nearestTasks = roadmap.slice(roadmap.indexOf('## Ближайшие 10 задач'));
const checklistTasks = nearestTasks.split('\n').filter((line) => /^\d+\. \[[ x]\]/.test(line.trim()));
assert.strictEqual(checklistTasks.length, 10);

console.log('mobileDesignRoadmap.test.js passed');
