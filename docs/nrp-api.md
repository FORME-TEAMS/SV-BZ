# NRP API contract

Обновлено: 2026-05-15

## GET `/api/nrp`

Server-side pagination/filter endpoint.

Query params:

- `page` — 1-based page number, default `1`.
- `size` — page size, default `200`, max `500`.
- `tab` — one of `tracker`, `pending_tracker`, `observed`, `important`, `archived`, `unprocessed`, `all`.
- `q` or `search` — search text across display number, place name, address, city, reason, tracker, status, franchisee, B2B and creator.

All list/export responses are additionally limited by the authenticated user's `cityScope`. NRP records include `city`; missing legacy values default to `Москва`.

Response:

```json
{
  "items": [],
  "page": 1,
  "size": 200,
  "total": 0,
  "pages": 1,
  "filters": { "tab": "tracker", "query": "" },
  "counts": {
    "tracker": 0,
    "pending_tracker": 0,
    "observed": 0,
    "important": 0,
    "archived": 0,
    "unprocessed": 0
  },
  "source": "mysql"
}
```

## Mutating endpoints

- `POST /api/nrp` creates one record and returns `{ success, record, version }`. The requested `city` must be inside the user's `cityScope`.
- `PUT /api/nrp/:displayNumber` updates one record and returns `{ success, record, version }`. Only admins or the user in `createdBy` (record owner) may update an NRP record.
- `DELETE /api/nrp/:displayNumber` soft-deletes one record and returns `{ success, record, version }`. The same owner/admin and city-scope rules apply.
- `POST /api/nrp/:displayNumber/restore` restores one soft-deleted record and returns `{ success, record, version }`. The same owner/admin and city-scope rules apply.

For optimistic locking, send `version`, `updatedAt`, or `If-Match` on `PUT`. A stale version returns HTTP `409` and `code: "NRP_VERSION_CONFLICT"`.

## Export

`GET /api/nrp/download?tab=tracker&q=text` exports the same server-side filter and city scope to CSV. Use `tab=all` to export all active records matching search.
