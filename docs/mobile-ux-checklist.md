# Mobile UX Checklist (Project-wide)

- [x] Header + sidebar controls are reachable with one hand (<=768px) on actively changed pages.
- [x] All updated filter panels collapse to one column on mobile.
- [x] Primary action buttons are full-width on mobile where forms are long.
- [x] Tables have card-view fallback or horizontal-safe rendering on changed modules.
- [x] Loading/empty/error states are visible without desktop-only cues for tasks, settings, schedule, finance pages and report-form admin.
- [x] No browser `alert/confirm` in critical changed flows; use `AppUI.confirmDanger`.
- [x] Modals close by backdrop + `Esc` and focus is restored where modal/drawer flows exist.
- [x] Touch targets are at least 44px high for updated action buttons.
- [x] Query state survives refresh/back navigation.
- [x] Retry action exists for network-backed lists.


## 2026-05-16 Visual QA / release readiness

- Schedule mobile manual QA lives in `docs/mobile-visual-qa.md` and covers search, role/zone changes, date rail selection, refresh, day-status edit and workers edit.
- The schedule QA baseline requires the viewport set `360×800`, `390×844`, `430×932` and `768×1024`.
- Evidence must include screenshots when a renderer is available, or an explicit renderer-unavailable note when it is not.
- Defect reports should include viewport, role, URL and `X-Request-Id` for API-backed schedule actions.

## 2026-05-16 Backend/API checks for mobile flows

- Schedule mobile controls are backed by contract coverage for source/range/workers/day-status endpoints and CSV source diagnostics.
- Mobile permission-denied states are covered for module guards, upload access, CSRF blocking, Basic Auth policy and 401/403 handling.
- CSV/export controls are covered for tasks, NRP, salary template/download, report-form admin, red-list, consumables and compensations.
- Public report-form upload limits are covered for file type, max photo count/size and 429 rate limit with `Retry-After`.
- UI retry/error mapping keeps explicit handling for 401, 403 and 500 states; 429 is covered by the public form API contract.
- Heatmap files remain baseline-only during this roadmap; heatmap tests stay in `npm test`.
- Health/readiness checks stay in the mobile PR gate through `tests/healthService.test.js` and `tests/observabilityApi.contract.test.js`.
- `tests/mobileBackendChecks.test.js` ties these backend/API gates to the mobile roadmap and operations runbook.

## 2026-05-16 Mobile pages polish batch

- `tasks` now uses shared mobile cards, filter grid, action panels and lighter import actions for the category/import/filter flow.
- `settings` user/zone/salary forms and cards now consume shared card/filter/action patterns while keeping table-card mobile fallback.
- `nrp` action menu, tabs, upload/edit cards and pagination controls now share mobile card/action/chip patterns.
- `salary` upload cards, CSV type controls, calculate actions and rate badges now use shared card/action/filter/chip rail classes.
- `compensations`, `consumables` and `red-list` finance flows now reuse shared mobile cards, filters, actions and select touch targets.
- `report-form` and `report-form-admin` now reuse shared mobile card/filter/action patterns for file input, validation/success states, filters and pagination/config controls.
- `tests/mobilePagesPolish.test.js` covers the page → pattern mapping for the full 10-item page-polish batch.

## 2026-05-16 Shared mobile design system

- Common tokens live in `public/style.css`: mobile spacing, card radius, action height, sticky top offset and bottom safe-area gap.
- Reusable classes are available for changed pages: `app-mobile-card`, `app-mobile-rail`, `app-mobile-chip-rail`, `app-mobile-actions`, `app-mobile-filter-grid`, `app-mobile-status-chip`, `app-mobile-sticky`, `app-mobile-bottom-actions`.
- Buttons inside `app-mobile-actions` inherit the shared 44px minimum touch target; inputs/selects inside `app-mobile-filter-grid` use one mobile layout.
- Horizontal rails use scroll snapping, hidden scrollbars and touch-friendly overflow behavior.
- Sticky/fixed mobile patterns must use the safe-area tokens instead of hard-coded top/bottom offsets.
- Schedule now consumes these shared classes so page-specific CSS can be reduced gradually without changing desktop behavior.
- Smoke coverage blocks regressions for missing shared classes, inline `style=` in changed schedule mobile sections and missing design-system documentation.

### Shared pattern coverage map

| Page / flow | Shared pattern | Test |
| --- | --- | --- |
| `schedule` controls | `app-mobile-actions`, `app-mobile-filter-grid`, `app-mobile-sticky` | `tests/mobileDesignSystem.test.js`, `tests/scheduleFrontend.smoke.test.js` |
| `schedule` week rail | `app-mobile-rail`, `app-mobile-chip-rail`, `app-mobile-chip` | `tests/mobileDesignSystem.test.js`, `tests/scheduleFrontend.smoke.test.js` |
| `schedule` performer cards | `app-mobile-card`, `app-mobile-action`, `app-mobile-status-chip` | `tests/mobileDesignSystem.test.js`, `tests/scheduleFrontend.smoke.test.js` |

### Mobile PR DoD

- Keep the current roadmap batch to exactly 10 checklist items.
- Reuse shared mobile classes before adding page-specific CSS.
- Cover new mobile patterns with smoke/coverage tests.
- Document manual viewport or screenshot status for perceptible UI changes.

## 2026-05-16 schedule mobile polish

- Schedule week rail is interactive: day chips are buttons with active/today states and scroll matching performer day cards into view.
- Performer cards now have compact/expanded modes with nearest-shift summary and one-tap full-week reveal.
- Mobile schedule controls use a sticky action panel; day-status buttons are full-width touch targets in mobile cards.
- Mobile empty/error states distinguish loading failure, no performers, no slots and missing zone data without relying on the desktop table.
- Schedule day and slot cards expose `aria-label`, `aria-selected` and `aria-describedby` where appropriate.
- Browser screenshot was not generated in this container because no renderer dependency is installed; use the viewport targets below in an environment with Chromium/Playwright.

### Schedule viewport targets

- 360×800: week rail scroll, compact performer card, day-status edit buttons.
- 390×844: sticky actions panel, selected/today day markers, error/empty states.
- 430×932: expanded performer week, slot badges and overlap badge readability.
- 768×1024: tablet handoff from mobile cards to desktop table remains readable.

## 2026-05-16 frontend hardening closure

- Tasks: delegated table actions, loading/error/empty rows, `aria-live` status messages, retry row, modal `Esc` close and focus return are covered by smoke tests.
- Schedule: mobile view now has a sticky week rail, performer cards, horizontally scrollable day chips and compact slot/off-day cards instead of forcing the desktop sticky table onto small screens.
- Settings: user/zone tables use delegated actions, mutating buttons use `withApiAction`, status messages have `aria-live`, and no inline handlers are allowed by smoke tests.
- Consumables/red-list: finance tables use mobile-safe card labels, delegated table actions, no inline handlers, loading/error states and rollback for optimistic status updates.
- Report-form admin: page status/toast areas expose `aria-live`, and upload/admin states are covered by smoke/coverage tests.
- Remaining frontend work should focus on broader legacy render extraction, not the closed roadmap hardening gates.

## 2026-05-15 iteration notes

- Tasks: table actions use delegated handlers, mutating buttons expose loading states, modal supports backdrop/`Esc` close and focus return.
- Settings: user and zone actions use delegated handlers; zone add/delete loading states are covered by smoke tests.
- Salary, schedule and tasks now have frontend smoke tests to prevent accidental inline handler regressions.
- Schedule: mobile summary/card list remains available, source diagnostics show local/remote/cache/fallback CSV status, and the retry button is exposed when the source falls back or errors.
- Next mobile follow-up: replace remaining horizontally-scrolled large tables with true card fallbacks where workflows require heavy mobile usage.
