const assert = require('assert');
const fs = require('fs');

const qaDoc = fs.readFileSync('docs/mobile-visual-qa.md', 'utf8');
const roadmap = fs.readFileSync('docs/mobile-design-roadmap-2026-05.md', 'utf8');
const checklist = fs.readFileSync('docs/mobile-ux-checklist.md', 'utf8');
const scheduleSmoke = fs.readFileSync('tests/scheduleFrontend.smoke.test.js', 'utf8');

assert.ok(qaDoc.includes('# Mobile Visual QA сценарии'));
assert.ok(qaDoc.includes('## Schedule mobile manual QA'));
assert.ok(qaDoc.includes('/schedule.html'));
assert.ok(qaDoc.includes('search') || qaDoc.includes('поиск'));
assert.ok(qaDoc.includes('роль/зону'));
assert.ok(qaDoc.includes('refresh'));
assert.ok(qaDoc.includes('day-status edit'));
assert.ok(qaDoc.includes('workers edit'));

['360×800', '390×844', '430×932', '768×1024'].forEach((viewport) => {
  assert.ok(qaDoc.includes(viewport), `QA doc should include ${viewport}`);
  assert.ok(checklist.includes(viewport), `checklist should include ${viewport}`);
});

[
  '/api/bookings/source',
  '/api/bookings/schedule/range',
  '/api/bookings/schedule/workers',
  '/api/bookings/schedule/day-status',
  'X-Request-Id',
  'aria-selected',
  'aria-live',
  'Esc',
  'focus restore',
  'browser renderer'
].forEach((token) => assert.ok(qaDoc.includes(token), `QA doc should include ${token}`));

assert.ok(roadmap.includes('Visual QA и релизная готовность начаты'));
assert.ok(roadmap.includes('1. [x] Подготовить manual QA сценарий для schedule mobile'));
assert.ok(roadmap.includes('docs/mobile-visual-qa.md'));
assert.ok(checklist.includes('Visual QA / release readiness'));
assert.ok(checklist.includes('Schedule mobile manual QA'));

assert.ok(scheduleSmoke.includes('scheduleMobileWeek'));
assert.ok(scheduleSmoke.includes("apiJson('/api/bookings/schedule/workers'"));
assert.ok(scheduleSmoke.includes("apiJson('/api/bookings/schedule/day-status'"));

console.log('mobileVisualQa.test.js passed');
