const assert = require('assert');
const fs = require('fs');

const style = fs.readFileSync('public/style.css', 'utf8');
const scheduleHtml = fs.readFileSync('public/schedule.html', 'utf8');
const scheduleJs = fs.readFileSync('public/schedule.js', 'utf8');
const roadmap = fs.readFileSync('docs/mobile-design-roadmap-2026-05.md', 'utf8');
const checklist = fs.readFileSync('docs/mobile-ux-checklist.md', 'utf8');

[
  '--mobile-space-xs',
  '--mobile-space-md',
  '--mobile-card-radius',
  '--mobile-action-height',
  '--mobile-sticky-top',
  '--mobile-bottom-gap',
  '--focus-ring',
  '--brand-primary',
  '--surface-glass',
  '--shadow-hover'
].forEach((token)=>assert.ok(style.includes(token), `${token} token should exist`));

[
  '.app-mobile-card',
  '.app-mobile-rail',
  '.app-mobile-chip-rail',
  '.app-mobile-actions',
  '.app-mobile-filter-grid',
  '.app-mobile-status-chip',
  '.app-mobile-sticky',
  '.app-mobile-bottom-actions'
].forEach((className)=>assert.ok(style.includes(className), `${className} class should exist`));

assert.ok(style.includes('min-height: var(--mobile-action-height)'));
assert.ok(style.includes('input:focus-visible'));
assert.ok(style.includes('env(safe-area-inset-top'));
assert.ok(style.includes('env(safe-area-inset-bottom'));
assert.ok(style.includes('scroll-snap-type: x proximity'));
assert.ok(style.includes('scrollbar-width: none'));
assert.ok(style.includes('Global visual polish pass'));
assert.ok(style.includes('scrollbar-color:rgba(37,99,235,.42)'));
assert.ok(style.includes('::selection'));
assert.ok(style.includes('.desktop-table-container:hover'));
assert.ok(style.includes('.shared-desktop-nav-item:hover,.mobile-nav-item:hover'));

assert.ok(scheduleJs.includes('app-mobile-actions app-mobile-filter-grid app-mobile-sticky'));
assert.ok(scheduleJs.includes('app-mobile-rail app-mobile-chip-rail'));
assert.ok(scheduleJs.includes('schedule-mobile-card app-mobile-card'));
assert.ok(scheduleJs.includes('schedule-mobile-toggle app-mobile-action'));
assert.ok(scheduleJs.includes('schedule-mobile-slot-status app-mobile-status-chip'));
assert.ok(scheduleJs.includes("['schedule-mobile-week-day', 'app-mobile-chip']"));
assert.ok(scheduleHtml.includes('top:var(--mobile-sticky-top)'));
assert.ok(!scheduleJs.includes('style='));
assert.ok(!scheduleHtml.includes('style='));

assert.ok(roadmap.includes('Общая mobile design system') || roadmap.includes('design system закрыта'));
assert.ok(checklist.includes('Shared mobile design system'));
assert.ok(checklist.includes('app-mobile-card'));
assert.ok(checklist.includes('safe-area'));
assert.ok(checklist.includes('Shared pattern coverage map'));
assert.ok(checklist.includes('Mobile PR DoD'));
assert.ok(checklist.includes('tests/mobileDesignSystem.test.js'));

console.log('mobileDesignSystem.test.js passed');
