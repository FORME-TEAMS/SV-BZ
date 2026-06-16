# City separation module coverage matrix

Updated: 2026-06-16

This matrix tracks city-separation readiness per module. Status values:

- `done` — covered by implementation and tests.
- `partial` — some safeguards exist, but the module still needs broader city-separation work.
- `todo` — not yet covered by the current city-separation batches.

| Module | City source | Required city on write | Read cityScope | Mutations cityScope | Export/import diagnostics | UI city indicator | Contract coverage | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| report-form public/admin | `cityDirectory` | done for new submissions + DB migration | done for list/export/status/delete | done for status/delete | done for CSV + debug/audit | done in table + admin stats | done | partial |
| settings users | `cityDirectory` | n/a | partial | partial | n/a | done via chips | partial | partial |
| salary | mixed module data | partial | partial | todo | partial | todo | partial | partial |
| NRP | mixed module data | partial | partial | todo | partial | todo | partial | partial |
| compensations | module data | todo | todo | todo | todo | todo | smoke only | todo |
| consumables | module data | todo | todo | todo | todo | todo | smoke only | todo |
| tasks | module data | todo | todo | todo | todo | todo | contract exists, city gap open | todo |
| daily-check | module data | partial | partial | todo | n/a | todo | contract exists, city gap open | partial |
| polygon stats | city-aware polygons | partial | partial | todo | n/a | partial | partial | partial |
| heatmap | city-aware map data | partial | partial | n/a | n/a | partial | partial | partial |
| availability map | city-aware map data | partial | partial | n/a | n/a | partial | partial | partial |
| location bookings | module data | partial | partial | todo | n/a | todo | partial | partial |

## Remaining high-level work by roadmap group

The top-level roadmap checkboxes are intentionally still open until each requirement is complete across all relevant modules, not only report-form.

- P0: 6 open — cross-module server guarantees and contract tests are still incomplete.
- P1: 6 open — UX work remains for city filters/badges/empty-states across modules.
- P2: 5 open — import/export diagnostics and city file layout remain broader than report-form.
- P3: 5 open — security/audit/metrics/runbook work exists for report-form/tooling but must be generalized.

## Next 50-task execution target

1. Pick one operational module family: `compensations` + `consumables` + `tasks`.
2. Add required server-side city normalization and cityScope checks for lists/exports/mutations.
3. Add city badges and city-aware empty-states in those tables.
4. Add contract tests for Москва vs Санкт-Петербург read/mutate denial per module.
5. Add CSV/export applied city scope fields per module.
