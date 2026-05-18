# Дорожная карта проекта без изменений тепловой карты

Обновлено: 2026-05-16

## Границы документа

Эта дорожная карта описывает развитие проекта **без работ по модулю тепловой карты**. На время выполнения этой карты запрещены изменения в:

- `public/heatmap.html`
- `public/heatmap.js`
- `routes/heatmap.js`
- `services/heatmapService.js`
- `tests/heatmap*.test.js`
- heatmap-секции `public/style.css`, если изменение не является глобальным и не влияет на карту

Если появляется критичный дефект тепловой карты, его нужно оформлять отдельной задачей/веткой и не смешивать с этой дорожной картой.

## Стратегические цели на 6 недель

1. **Стабилизировать бизнес-критичные сценарии**: NRP, расписание, зарплата, настройки пользователей, заявки публичной формы.
2. **Снизить риск регрессий** через smoke/contract tests для страниц и API, которые активно меняются.
3. **Убрать legacy-паттерны frontend**: inline handlers, ручные `innerHTML`-таблицы без делегирования, разрозненные API helpers.
4. **Укрепить backend-целостность**: транзакции, точечные SQL-операции, единый формат ошибок, audit для ключевых действий.
5. **Подготовить проект к регулярным релизам**: health-check, runbook, чеклист деплоя и rollback.

## Текущий статус

### Уже сделано

- Большие frontend-файлы начали разделяться на отдельные assets: `salary.css`, `salary.js`, `schedule-utils.js`, `nrp-shell.js`.
- Для нескольких страниц заменены inline/legacy handlers на `addEventListener` и делегирование.
- Для settings добавлены loading-состояния и отдельный smoke-test.
- Workshifts source logic вынесена из маршрута в сервис.
- Добавлены `/health` и `/ready`, request id, structured logs и operation duration для upload/CSV flows.
- Добавлены runbook деплоя/rollback, operations runbook, migration checklist и документация переменных окружения.

### Главные оставшиеся риски

- Финансово-операционные страницы закрыты smoke/contract/export/audit coverage; остаётся общий frontend cleanup legacy rendering.
- Public form hardening закрыт: rate limit, upload validation, статусы, audit, status filters, export и lifecycle docs покрыты тестами.
- Security roadmap закрыт базовыми guard/policy/test пунктами; CSP nonce/hash остаётся отдельной будущей миграцией без новых inline-долгов.
- Дорожная карта закрыта по запланированным 10-пунктовым проходам; дальнейший frontend cleanup можно вести отдельной картой по render extraction.

## Принцип выполнения

Работа выполняется итерациями по **10 задач**. Каждая итерация должна:

- не затрагивать тепловую карту;
- завершаться зелёным `npm test`;
- добавлять или обновлять smoke/unit test при изменении поведения;
- иметь маленький, читаемый PR с понятным scope;
- не смешивать frontend-polish, backend-миграции и UX-эксперименты без необходимости.

## Этап 1 — Frontend hardening без тепловой карты

Цель: закрыть самые дешёвые источники UI-регрессий.

### Итерация 1.1 — UI-события и состояния

Статус на 2026-05-16: выполнено в текущей итерации.

1. [x] Убрать оставшиеся inline handlers на legacy-страницах, кроме явно замороженной тепловой карты.
2. [x] Перевести таблицы settings, tasks, consumables, red-list на единый подход к делегированию действий.
3. [x] Добавить единые loading/empty/error rows для таблиц tasks и consumables.
4. [x] Добавить `aria-live` для статусов загрузки на страницах tasks, settings, report-form-admin.
5. [x] Добавить фокус-возврат после закрытия modal/drawer в tasks и settings.
6. [x] Проверить `Esc`-закрытие всех modal/drawer сценариев, кроме тепловой карты.
7. [x] Убрать прямое управление `style.display` в новых изменяемых frontend-файлах.
8. [x] Добавить smoke-test для tasks frontend.
9. [x] Добавить smoke-test для settings frontend расширенный: loading, delegated handlers, no `.onclick`.
10. [x] Обновить mobile UX checklist по факту закрытых пунктов.

### Итерация 1.2 — API helper consolidation

Статус на 2026-05-15: выполнено в текущей итерации.

1. [x] Зафиксировать целевой frontend API helper: `apiClient` + `AppRuntime.withApiAction`.
2. [x] Перевести settings на общий helper с единым timeout/error handling.
3. [x] Перевести tasks на общий helper.
4. [x] Перевести consumables на общий helper.
5. [x] Перевести red-list на общий helper.
6. [x] Убрать дублирующие локальные `apiJson` там, где они больше не нужны.
7. [x] Добавить единый `normalizeApiError` для HTTP 400/401/403/404/409/500.
8. [x] Добавить UI-тексты для auth/permission ошибок.
9. [x] Обновить smoke tests под новый helper.
10. [x] Зафиксировать frontend API conventions в `docs/frontend-api-conventions.md`.

## Этап 2 — NRP: целостность и масштабируемость

Цель: сделать NRP устойчивым к росту данных и одновременной работе пользователей.

### Итерация 2.1 — Repository layer

Статус на 2026-05-15: выполнено в текущей итерации.

1. [x] Ввести `services/nrpRepository.js` для SQL-операций NRP.
2. [x] Заменить full-table rewrite на точечный `INSERT`/`UPDATE`/soft-delete.
3. [x] Обернуть bulk upload в транзакцию.
4. [x] Добавить `updated_at`/version в API responses.
5. [x] Добавить optimistic locking для редактирования записи.
6. [x] Перевести history endpoint на выборку по `entity_type/entity_id` в SQL.
7. [x] Добавить contract tests для create/update/delete/restore.
8. [x] Добавить тест на конфликт параллельного изменения.
9. [x] Добавить audit action names для ключевых переходов статуса.
10. [x] Подготовить миграцию и rollback-инструкцию.

### Итерация 2.2 — Server-side filtering

Статус на 2026-05-15: выполнено в текущей итерации.

1. [x] Перенести pagination NRP в SQL.
2. [x] Перенести search/filter/tab selection в SQL.
3. [x] Добавить индексы под `deleted_at`, `processing_status`, `display_number`, `created_by`.
4. [x] Ограничить максимальный размер страницы на backend.
5. [x] Добавить response meta: `page`, `size`, `total`, `pages`, `filters`.
6. [x] Обновить frontend NRP под новый контракт.
7. [x] Добавить skeleton/loading state для NRP таблиц при смене page/tab.
8. [x] Добавить тесты на фильтры и pagination.
9. [x] Проверить CSV export на больших выборках.
10. [x] Обновить документацию NRP API.

## Этап 3 — Расписание, задачи и зоны

Цель: сделать расписание и задачи предсказуемыми для администраторов и операторов.

### Итерация 3.1 — Schedule UX/API

Статус на 2026-05-15: выполнено в текущей итерации.

1. [x] Документировать формат `workshifts_*.csv` и fallback-источники.
2. [x] Добавить диагностику источника расписания в UI: local/remote/cache.
3. [x] Добавить backend endpoint `/api/bookings/source` для статуса CSV-источника.
4. [x] Добавить retry/refresh state при ошибке загрузки удалённого CSV.
5. [x] Добавить contract test для remote workshifts listing.
6. [x] Добавить unit tests для `workshiftsSource` edge cases.
7. [x] Разделить render schedule table/mobile cards на отдельные frontend helpers.
8. [x] Добавить URL-state для роли и даты расписания.
9. [x] Добавить smoke-test schedule frontend.
10. [x] Обновить mobile checklist для schedule.

### Итерация 3.2 — Tasks consistency

Статус на 2026-05-15: выполнено в текущей итерации.

1. [x] Ввести enum/справочник статусов задач.
2. [x] Добавить server-side validation для create/update tasks.
3. [x] Добавить audit для create/update/delete/sync задач.
4. [x] Добавить permissions guard для tasks, если модуль должен быть управляемым правами.
5. [x] Перенести фильтрацию tasks в query-state helper полностью.
6. [x] Добавить CSV import preview для tasks.
7. [x] Добавить contract tests для tasks CRUD.
8. [x] Добавить smoke-test для tasks UI.
9. [x] Улучшить empty/error/retry states.
10. [x] Документировать tasks API.

## Этап 4 — Salary, compensations, consumables, red-list

Цель: привести финансово-операционные страницы к единому качеству UI и тестов.

### Итерация 4.1 — Salary

Статус на 2026-05-15: выполнено в текущей итерации.

1. [x] Разделить `salary.js` на `salary-api.js`, `salary-render.js`, `salary-events.js`.
2. [x] Убрать глобальные mutable-переменные, где их можно заменить state object.
3. [x] Добавить smoke-test salary frontend.
4. [x] Добавить тест на CSV download fallback.
5. [x] Добавить явную валидацию типа файла и размера до upload.
6. [x] Добавить drag/drop keyboard alternative.
7. [x] Показать источник ставок зарплаты и дату обновления.
8. [x] Добавить frontend empty/error state для результатов расчёта.
9. [x] Добавить backend contract test для `/api/salary/upload`.
10. [x] Документировать формат CSV зарплаты.

### Итерация 4.2 — Compensations/consumables/red-list

Статус на 2026-05-16: выполнено в текущей итерации.

1. [x] Унифицировать таблицы и cards на мобильных экранах.
2. [x] Добавить smoke-tests для consumables и red-list с no-inline-handler проверками.
3. [x] Добавить loading state для всех mutating buttons.
4. [x] Добавить optimistic UI только там, где есть rollback.
5. [x] Добавить contract tests для CRUD routes.
6. [x] Добавить audit для всех финансовых/кадровых изменений.
7. [x] Добавить CSV export tests.
8. [x] Привести ошибки к единому frontend формату.
9. [x] Добавить URL-state для red-list фильтров.
10. [x] Обновить user-facing тексты ошибок.

## Этап 5 — Публичная форма и админка заявок

Цель: повысить надёжность публичного входа данных и администрирования заявок.

### Итерация 5.1 — Public form hardening

Статус на 2026-05-16: выполнено в текущей итерации.

1. [x] Добавить rate limit на public submit.
2. [x] Проверить ограничения upload types/size на backend.
3. [x] Добавить user-friendly ошибки upload validation.
4. [x] Добавить статусы заявки: new/in_progress/done/rejected.
5. [x] Добавить audit для изменения статуса заявки.
6. [x] Добавить фильтр по статусу в админке.
7. [x] Добавить bulk export с учетом фильтров.
8. [x] Добавить smoke-test public form upload states.
9. [x] Добавить contract tests для submit/config/export.
10. [x] Документировать lifecycle заявки.

## Этап 6 — Security и доступы

Цель: снизить риски вокруг cookie-auth, uploads и прав.

Статус на 2026-05-16: выполнено в текущей итерации.

1. [x] Добавить CSRF protection для mutating routes.
2. [x] Проверить module guards для всех страниц и API.
3. [x] Ограничить `/uploads` объектными правами или signed URLs.
4. [x] Добавить audit export/download действий.
5. [x] Добавить session invalidation после смены пароля.
6. [x] Добавить защиту от деактивации последнего admin.
7. [x] Добавить policy для Basic Auth: где разрешён и как отключается.
8. [x] Зафиксировать поэтапную nonce/hash стратегию CSP и запрет новых inline-долгов.
9. [x] Добавить security checklist в PR template/runbook.
10. [x] Добавить tests для permission denied сценариев.

## Этап 7 — Observability и эксплуатация

Цель: сделать проблемы видимыми до обращения пользователей.

Статус на 2026-05-16: выполнено в текущей итерации.

1. [x] Добавить `/health` endpoint: app, DB, migrations, filesystem paths.
2. [x] Добавить `/ready` endpoint для деплоя.
3. [x] Ввести request id и structured logs.
4. [x] Добавить логирование длительности CSV parsing/upload операций.
5. [x] Добавить runbook деплоя.
6. [x] Добавить runbook rollback.
7. [x] Добавить runbook восстановления БД и uploads.
8. [x] Добавить checklist миграций.
9. [x] Добавить мониторинг failed login/rate limit/audit write failures.
10. [x] Документировать переменные окружения.

## Итог закрытия

Статус: roadmap закрыта 2026-05-16. Все 5 проходов по 10 пунктов закрыты:

1. [x] Observability и эксплуатация.
2. [x] Security и доступы.
3. [x] Public form hardening.
4. [x] Compensations/consumables/red-list.
5. [x] UI-события и состояния.

Следующие улучшения нужно оформлять новой дорожной картой или отдельным scoped PR, чтобы не размывать завершённый набор работ. Новая mobile-first карта заведена в `docs/mobile-design-roadmap-2026-05.md`.

## Definition of Done для каждой итерации

- `npm test` проходит локально и в CI.
- Изменения не затрагивают тепловую карту, если задача не оформлена отдельно.
- Для нового поведения есть smoke/unit/contract test или явное объяснение, почему тест не нужен.
- Все новые UI-действия имеют loading/error/empty state.
- Нет новых inline `onclick`, browser `alert/confirm`, несанкционированных `style=` в изменяемых страницах.
- Обновлена документация, если изменился контракт API или пользовательский flow.

## Ближайшие 10 задач

Статус на 2026-05-16: закрыта `Итерация 1.1 — UI-события и состояния`.

1. [x] Подтвердить отсутствие inline handlers на изменяемых legacy-страницах.
2. [x] Подтвердить delegated table actions для settings/tasks/consumables/red-list.
3. [x] Подтвердить loading/empty/error rows для tasks и consumables.
4. [x] Добавить и проверить `aria-live` статусы tasks/settings/report-form-admin.
5. [x] Подтвердить focus restore после закрытия tasks modal; settings не имеет modal/drawer flow.
6. [x] Подтвердить `Esc` close для modal/drawer сценариев кроме heatmap.
7. [x] Подтвердить отсутствие `style.display` в новых изменяемых frontend-файлах.
8. [x] Подтвердить tasks frontend smoke-test.
9. [x] Расширить settings smoke-test loading/delegation/no `.onclick` проверками.
10. [x] Обновить mobile UX checklist по факту закрытых пунктов.
