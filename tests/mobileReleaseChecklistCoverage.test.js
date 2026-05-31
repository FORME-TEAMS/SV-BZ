const assert = require('assert');
const fs = require('fs');

const checklist = fs.readFileSync('docs/settings-mobile-release-checklist-2026-05-26.md', 'utf8');
const notes = fs.readFileSync('docs/mobile-release-notes-settings-2026-05-26.md', 'utf8');
const observability = fs.readFileSync('docs/mobile-postrelease-observability-2026-05-26.md', 'utf8');

assert.ok(checklist.includes('/api/me/password'));
assert.ok(checklist.includes('/api/settings/*'));
assert.ok(checklist.includes('горизонтального выезда'));
assert.ok(notes.includes('schedule mobile'));
assert.ok(notes.includes('чекбоксов прав доступа'));
assert.ok(observability.includes('csrf_origin_blocked'));
assert.ok(observability.includes('x-request-id'));

console.log('mobileReleaseChecklistCoverage.test.js passed');
