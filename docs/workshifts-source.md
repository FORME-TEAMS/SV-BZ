# Workshifts CSV source

Обновлено: 2026-05-15

## Формат файла

Расписание читает CSV-файлы с именем `workshifts_*.csv` или `workshifts_*.cvs`.

Ожидаемые поля определяются текущим CSV parser flow для booking slots:

- ФИО исполнителя.
- Зона/локация слота.
- Дата начала.
- Время начала и окончания.
- Статус слота.
- Роль/тип исполнителя, если поле есть в выгрузке.

Файл должен быть доступен серверу как локальный файл или через HTTP(S)-источник.

## Приоритет источников

Backend выбирает источник в таком порядке:

1. **Local** — самый новый `workshifts_*.csv|*.cvs` из директорий-кандидатов:
   - `app.locals.workshiftsDir`;
   - `WORKSHIFTS_DIR`;
   - `%USERPROFILE%/Downloads`;
   - `C:\Users\Администратор\Downloads`;
   - `C:\Users\Administrator\Downloads`.
2. **Remote** — `WORKSHIFTS_REMOTE_URL`, `REMOTE_WORKSHIFTS_URL` или `WORKSHIFTS_REMOTE_BASE_URL`.
   - Если URL указывает прямо на `workshifts_*.csv`, используется этот файл.
   - Если URL указывает на HTML listing, backend выбирает самый новый `workshifts_*.csv|*.cvs` по `Last-Modified` или дате в имени.
3. **Cache** — последний успешно скачанный/найденный файл, если текущая local/remote проверка завершилась ошибкой.
4. **Fallback** — `app.locals.csvPath` или `data/bookings.csv`.

## Диагностика

`GET /api/bookings/source` возвращает текущий выбранный источник:

```json
{
  "source": "local",
  "label": "Локальный workshifts CSV",
  "remoteUrl": "",
  "cachedFrom": "",
  "error": "",
  "checkedAt": "2026-05-15T00:00:00.000Z",
  "file": {
    "exists": true,
    "path": "/path/to/workshifts_2026_05_15.csv",
    "name": "workshifts_2026_05_15.csv",
    "size": 12345,
    "mtimeMs": 1778800000000,
    "mtime": "2026-05-15T00:00:00.000Z"
  }
}
```

UI расписания также получает `csvSource` в ответе `/api/bookings/schedule/range` и показывает строку `Источник CSV` над таблицей.
