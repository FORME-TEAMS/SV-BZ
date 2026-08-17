# Salary CSV format

Обновлено: 2026-05-15

## Upload endpoint

`POST /api/salary/upload` accepts `multipart/form-data`:

- `file` — required CSV file, `.csv` extension only, up to 20 MB.
- `interval` — grouping interval in minutes, defaults to `30`.
- `fileType` — `general`, `engineering`, `courier`, or `mover` depending on the source export.

The frontend validates the extension and size before upload and shows an empty/error state if the file is missing or invalid.

## Expected columns

The salary template exposes the expected operational export headers:

- `ID задачи`
- `ID исполнителя`
- `ФИО исполнителя`
- `ID слота`
- `ID локации`
- `Название`
- `ID вендинга`
- `Тип задачи`
- `План`
- `Факт`
- `Регион`
- `Дата создания`
- `Дата назначения`
- `Итоговый статус`
- `Дата итогового статуса`
- `Резолюция`

Download a sample via `GET /api/salary/template.csv`.

## Response

Successful uploads return:

- `csvData` and `filename` for report download fallback.
- `salarySettings` and `salarySettingsSource` so the UI can show the active rate source and update time.
- `stats` with totals.
- `cityStats.fraud` with per-employee counts and machine lists for tasks completed less than five minutes after creation; courier charging stations and machine values containing `@` are excluded.
- `employees` with per-employee and per-day details.
