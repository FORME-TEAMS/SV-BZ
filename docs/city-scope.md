# City-scoped access

The application stores a per-user `cityScope` in `app_users.city_scope_json`.

- Admins with an empty city list can see all cities.
- Managers/viewers with an empty city list default to `Москва` so existing users do not automatically see future cities.
- Admins can edit the city list on the Settings page with a multi-select from the city directory.
- Module permissions still control which sections a user can open; `cityScope` limits the data returned inside supported modules.

City filtering is currently applied to:

- report form submissions: list, CSV export, status changes, and delete checks;
- heatmap operation aggregation;
- salary CSV upload/calculation;
- NRP list/export/create/update/delete/restore.

When adding a module that contains city/region data, use `cityScopeForQuery`, `canAccessCity`, or `filterRowsByUserCity` from `services/authService.js` instead of trusting only frontend filters.

## Code review checklist

Before approving a route, import, export, scheduled job, or UI entry point that reads city-owned data, verify:

- `cityScope applied?` Server-side code resolves the requested city through `resolveCity`/`cityScopeForQuery` and checks `canAccessCity` before DB/file reads or writes.
- `cityScope applied?` Exports include the applied scope/filter in payload, CSV headers, and audit context.
- `cityScope applied?` Writes, deletes, imports, and sync jobs constrain SQL/file operations to allowed cities and return `403` before touching forbidden city rows.
- `cityScope applied?` Denials call `recordCityScopeDenied({ module, route, city, user })` so diagnostics can identify the blocked module/route/city.

Related planning: `docs/city-roadmap-2026-05.md`. New city runbook: `docs/add-city-runbook.md`.
