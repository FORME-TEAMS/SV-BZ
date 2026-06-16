# Tasks API contract

Обновлено: 2026-05-15

## Statuses

`GET /api/tasks/statuses` returns the canonical task status list:

```json
{ "statuses": ["Новая", "В работе", "Ожидание", "Завершена"] }
```

Create/update endpoints reject unknown statuses with `400` and `code: "TASK_VALIDATION_ERROR"`.

## Categories

- `GET /api/tasks/categories` — list categories sorted by name.
- `POST /api/tasks/categories` — create a category with `{ "name": "Ремонт" }`.

## Tasks CRUD

`GET /api/tasks` returns tasks joined with category names.

`POST /api/tasks` creates a task:

```json
{
  "displayNumber": "A-001",
  "placeName": "Название точки",
  "address": "Адрес",
  "status": "Новая",
  "categoryId": 7
}
```

Required fields: `displayNumber`, `placeName`, `status`, `categoryId`.

`PUT /api/tasks/:id` updates the same fields and requires a positive numeric `id`.

`DELETE /api/tasks/:id` deletes a task by numeric id.

Create/update/delete/sync actions write audit records with entity type `task` or `task_category`.

## CSV flows

- `GET /api/tasks/template.csv` downloads an import template.
- `GET /api/tasks/export/filtered.csv?q=&status=&categoryId=` exports the filtered task list for map/import workflows.
- Frontend CSV import previews the selected CSV/TXT file before creating tasks. Required headers are `display_number`, `place_name`, `address`.

## Access

When routed through the main API router, `/api/tasks` is protected by the `slots` module permission guard.
