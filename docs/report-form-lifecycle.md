# Report form lifecycle

## Статусы заявки
new -> in_progress -> done/rejected. Смена статусов пишется в audit action: status_change.

## Защита от злоупотреблений
Лимиты REPORT_FORM_RATE_LIMIT_WINDOW_MS и REPORT_FORM_RATE_LIMIT_MAX, валидация типов фото и размера MAX_REPORT_PHOTO_SIZE.

## CSV export
Экспорт через /report-form/export.csv с фильтром по status.
