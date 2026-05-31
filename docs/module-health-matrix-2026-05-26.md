# Module Health Matrix (2026-05-26)

| Module | Current status | Main risks | Priority |
|---|---|---|---|
| Settings | Stabilized after mobile/access hardening | Growth of JS complexity | P1 |
| Schedule | Mobile overflow fixed | Dense UI / interaction complexity | P1 |
| Tasks | Core flows stable | CSV sync edge-cases | P2 |
| Salary | Core upload stable | Mobile UX consistency | P1 |
| NRP | Stable smoke | Large UI surface, pagination/perf | P2 |
| Compensations | Contracts pass | DB/network environment flakiness | P1 |
| Consumables | Stable | Mobile table readability | P2 |
| Red-list | Stable | Filter UX consistency | P2 |
| Report Form (public/admin) | Hardened and covered | Upload/file edge-cases | P1 |
| Heatmap/Availability | Stable smoke/contracts | Data-source reliability | P1 |

## Next cross-module focus
1. Shared mobile layout consistency (cards, tables, actions).
2. Unified error UX for 400/401/403/500.
3. Contract-level coverage for critical create/update/delete flows.
4. Long-run stability and flaky external dependency map.
