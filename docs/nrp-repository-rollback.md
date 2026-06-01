# NRP repository migration and rollback notes

Обновлено: 2026-05-15

## Что меняется

- Одиночные create/update/delete/restore NRP больше не переписывают всю таблицу `nrp_records`.
- Bulk upload добавляет только новые записи и выполняется в транзакции при доступной MySQL.
- API responses для изменённых записей возвращают `record.version` / `record.updatedAt`.
- PUT `/api/nrp/:displayNumber` поддерживает optimistic locking через `version`, `updatedAt` или `If-Match`.
- История записи читается из `audit_logs` по `entity_type` + `entity_id`.

## Миграция

Для ускорения точечных операций можно применить:

```sql
SOURCE migrations/004_nrp_repository_indexes.sql;
```

Индексы не меняют данные и не обязательны для корректности логики, но уменьшают риск деградации на больших таблицах.

## Rollback

1. Остановить приложение или перевести его в read-only режим.
2. Откатить код на commit до внедрения repository writes.
3. Если применялись индексы, удалить их:

```sql
ALTER TABLE nrp_records DROP INDEX idx_nrp_deleted_at;
ALTER TABLE nrp_records DROP INDEX idx_nrp_processing_status;
ALTER TABLE nrp_records DROP INDEX idx_nrp_updated_at;
```

4. Если инцидент связан с некорректными изменениями данных, восстановить `nrp_records` из backup, сделанного перед релизом.
5. После отката проверить сценарии: список NRP, создание, редактирование, soft-delete, restore и CSV export.
