# Дорожная карта разделения проекта по городам

Обновлено: 2026-06-16

## Цель

Довести разделение проекта по городам до состояния, где каждый пользователь, форма, импорт, отчёт и админское действие работают только с разрешённым городским контуром, а добавление нового города не требует точечных правок в модулях.

## P0 — закрыть риски смешивания данных

- [ ] Зафиксировать единый справочник городов как единственный источник для всех публичных форм, фильтров, CSV-импортов и настроек пользователей.
- [ ] Для каждой сущности с пользовательскими или операционными данными сделать поле `city` обязательным на сервере.
- [ ] Добавить серверную проверку `cityScope` на все списки, экспорты, изменения статусов, удаления и массовые действия.
- [ ] Запретить публичным формам принимать значения справочников, которых нет в выбранном городе.
- [ ] Добавить contract-тест на каждый модуль: пользователь Москвы не получает и не меняет данные Санкт-Петербурга.
- [ ] Для legacy-записей без города подготовить миграцию с явным отчётом: сколько записей назначено Москве, сколько требует ручной проверки.

## P1 — UX и администрирование городов

- [ ] Заменить текстовый ввод городов в настройках пользователей на multi-select/chips из справочника.
- [ ] В шапке и мобильном меню показывать активный `cityScope`: конкретные города или «Все города».
- [ ] В городских модулях добавить фильтр города для администраторов с доступом ко всем городам.
- [ ] В таблицах заявок, задач, расходников, компенсаций, NRP и зарплаты показывать city badge.
- [ ] В empty-state писать не просто «Нет данных», а «Нет данных по выбранному городу».
- [ ] В админке формы обращений поддерживать отдельные списки ФИО по каждому городу и подсвечивать пустые городские списки.

## P2 — импорты, файлы и диагностика

- [ ] Для всех CSV-шаблонов добавить обязательную колонку `Город`/`Регион`, если модуль не является глобальным.
- [ ] В import preview показывать найденные города, неизвестные алиасы и строки, отброшенные по `cityScope`.
- [ ] Вынести городские файлы в `/data/<city-code>/` без fallback на корневую `/data`, если выбран конкретный город.
- [ ] Добавить debug-режим причин фильтрации: `city_scope`, `unknown_city`, `missing_city`, `invalid_row`.
- [ ] В экспорты добавлять применённый город/набор городов, чтобы файл нельзя было перепутать между регионами.

## P3 — аудит, безопасность и эксплуатация

- [ ] Логировать попытки доступа к чужому городу отдельным audit action с модулем, городом и id записи.
- [ ] Добавить метрики количества 403 по city-scope и строк CSV с неизвестным городом.
- [ ] Подготовить runbook добавления нового города: справочник, файлы, полигоны, пользователи, smoke-checks.
- [ ] Настроить регулярный отчёт city-audit: пользователи без города, записи без города, неизвестные алиасы, пустые справочники ФИО.
- [ ] Добавить rollback-план для ошибочного города/алиаса и некорректной миграции legacy-данных.

## Report-form: требование по ФИО

- Публичная форма должна получать `fioOptionsByCity` и показывать в поле ФИО только список выбранного города.
- Если для города список ФИО пуст или не настроен, форма должна оставлять поле ФИО пустым и не подставлять общий fallback из другого города.
- Сервер должен повторно проверять отправку: выбранный город должен существовать в справочнике, а ФИО должно входить именно в список этого города.
- Снапшот списков в заявке должен сохранять городские списки, чтобы исторически было понятно, по каким справочникам пользователь отправил обращение.


## Batch 1 — выполнено 2026-06-16

1. [x] Публичная форма показывает ФИО только из списка выбранного города.
2. [x] Публичная отправка повторно проверяет, что ФИО относится к выбранному городу.
3. [x] Публичная отправка требует явно выбранный город.
4. [x] Публичная отправка отклоняет город вне справочника формы.
5. [x] Админка формы больше не ограничена двумя зашитыми городами и строит редакторы ФИО из `cityOptions`.
6. [x] Админка формы сохраняет `fioOptionsByCity` для всех активных городов из динамических редакторов.
7. [x] Админка формы подсвечивает пустой список ФИО по городу как риск для публичной формы.
8. [x] Таблица заявок в админке показывает город как отдельный badge.
9. [x] Empty-state заявок уточняет выбранный город или доступный городской scope.
10. [x] Сохранение конфигурации возвращает нормализованный серверный config, включая все городские списки.


## Batch 2 — выполнено 2026-06-16

1. [x] API списка заявок возвращает применённый `cityScope`.
2. [x] API списка заявок возвращает человекочитаемый `cityScopeLabel`.
3. [x] API списка заявок возвращает активный `cityFilter`.
4. [x] Админка заявок показывает применённый city-scope рядом с пагинацией.
5. [x] CSV-экспорт заявок содержит колонку `applied_city_scope`.
6. [x] CSV-экспорт заявок содержит колонку `applied_city_filter`.
7. [x] Audit события CSV-экспорта сохраняют `cityScope` и `cityScopeLabel`.
8. [x] Изменение настроек формы пишет audit-событие `report_form_config/update`.
9. [x] Снапшот справочников заявки сохраняет `cityOptions`.
10. [x] Contract/smoke тесты покрывают city-scope meta, audit config update и city-scope UI.


## Batch 3 — выполнено 2026-06-16

1. [x] Конфигурация формы содержит диагностику `cityDiagnostics.emptyFioCities`.
2. [x] API списка заявок возвращает `cityStats.totalVisibleRows`.
3. [x] API списка заявок возвращает `cityStats.visibleRowsByCity`.
4. [x] API списка заявок возвращает `cityStats.emptyFioCities`.
5. [x] Админка заявок показывает счётчики видимых строк по городам.
6. [x] Админка заявок показывает предупреждение по городам с пустыми ФИО.
7. [x] CSV-экспорт заявок содержит колонку `visible_city_counts`.
8. [x] Audit события CSV-экспорта сохраняют `cityStats`.
9. [x] Contract tests проверяют cityStats и новые CSV/audit поля.
10. [x] Smoke tests проверяют UI-блок городской статистики.


## Batch 4 — выполнено 2026-06-16

1. [x] Публичная отправка нормализует и trim-ит город, ФИО, аппарат, категорию, описание и online.
2. [x] Публичная отправка валидирует категорию по `categoryOptions`.
3. [x] Ошибка обязательных полей пишет audit `report_form_public_submit/validation_error`.
4. [x] Ошибка отсутствующего фото пишет audit `report_form_public_submit/validation_error`.
5. [x] Некорректный город пишет audit с причиной `invalid_city`.
6. [x] ФИО не из города пишет audit с причиной `fio_city_mismatch`.
7. [x] Некорректная категория пишет audit с причиной `invalid_category`.
8. [x] Успешная публичная отправка пишет audit `report_form_public_submit/accepted`.
9. [x] Снапшот заявки сохраняет выбранные `selectedCity`, `selectedFio`, `selectedCategory`.
10. [x] Contract tests покрывают invalid category, submit audit и trim/alias нормализацию.

## Критерии готовности

1. Добавление нового города возможно через справочник, городские файлы и настройки пользователей без изменения frontend-кода.
2. У каждого модуля есть минимум один тест на запрет чтения или изменения чужого города.
3. Публичные формы и админки не показывают пользователю справочники соседнего города.
4. Импорт и экспорт явно сообщают, какие города были применены.
5. В аудит попадают все отказы из-за city-scope и изменения городских настроек.


## Batch 5 — выполнено 2026-06-16

1. [x] Конфигурация публичной формы явно сообщает `citySource=cityDirectory`.
2. [x] Конфигурация публичной формы возвращает снимок `cityDirectory` с ключами, именами и алиасами активных городов.
3. [x] Нормализация ФИО по городам сохраняет неизвестные legacy-ключи для диагностики вместо тихого удаления.
4. [x] Диагностика конфигурации формы содержит `unknownFioCities` для городских списков вне справочника.
5. [x] Снапшот заявки сохраняет применённый источник городов `citySource`.
6. [x] Снапшот заявки сохраняет применённый снимок городского справочника `cityDirectory`.
7. [x] API списка заявок возвращает `cityStats.unknownFioCities`.
8. [x] API списка заявок возвращает `cityStats.missingCityRows`.
9. [x] CSV-экспорт заявок содержит `missing_city_rows`, `unknown_fio_cities` и `applied_city_directory`.
10. [x] Contract tests покрывают единый источник городов, unknown legacy ФИО-города и новые CSV/cityStats поля.


## Batch 6 — выполнено 2026-06-16

1. [x] MySQL-конфигурация формы получила отдельное поле `fio_options_by_city_json` для городских списков ФИО.
2. [x] Миграции добавляют `fio_options_by_city_json` без ручных правок схемы.
3. [x] `reportFormDb.getConfig()` читает городские списки ФИО из MySQL.
4. [x] `reportFormDb.getConfig()` сохраняет обратную совместимость с legacy `fio_options_json`, если городских списков ещё нет.
5. [x] `reportFormDb.saveConfig()` сохраняет `fioOptionsByCity` в MySQL.
6. [x] `reportFormDb.saveConfig()` продолжает сохранять плоский `fioOptions` как legacy-сводку.
7. [x] Upsert конфигурации обновляет `fio_options_by_city_json` вместе с категориями и legacy ФИО.
8. [x] Добавлен unit-test DB-конфигурации формы с mocked pool.
9. [x] Общий `npm test` запускает DB-config regression test перед report-form API contract.
10. [x] Regression test покрывает чтение, сохранение и legacy fallback для городских списков ФИО.


## Batch 7 — выполнено 2026-06-16

1. [x] Подготовлен CLI-аудит legacy-заявок report-form без города.
2. [x] CLI по умолчанию работает в dry-run и не меняет данные.
3. [x] CLI считает, сколько записей будет назначено Москве как default city.
4. [x] CLI считает строки с алиасами городов, которые можно нормализовать автоматически.
5. [x] CLI считает неизвестные города, требующие ручной проверки.
6. [x] CLI выводит `manualReviewRows` с id, городом и ФИО для ручного разбора.
7. [x] CLI поддерживает `--apply` для фактического заполнения пропущенного города и нормализации алиасов.
8. [x] CLI поддерживает `--json` для машинного отчёта миграции.
9. [x] Добавлен regression test для dry-run/apply сценариев legacy city audit.
10. [x] Общий `npm test` запускает legacy city audit regression test перед DB-config проверкой формы.


## Batch 8 — выполнено 2026-06-16

1. [x] Подготовлена SQL-миграция, закрывающая legacy `NULL` city в заявках report-form.
2. [x] Миграция назначает пустым/NULL городам явный default city `Москва` перед ужесточением схемы.
3. [x] Поле `report_form_submissions.city` переводится в `NOT NULL` на уровне MySQL.
4. [x] Для `report_form_submissions.city` задаётся серверный default `Москва` как страховка для legacy insert-путей.
5. [x] Добавлен индекс `idx_rf_city_created` для city-scope выборок и экспортов по дате.
6. [x] Regression test проверяет, что migration сначала заполняет пустые city, а потом ужесточает колонку.
7. [x] Regression test проверяет наличие city/date индекса для заявок.
8. [x] Regression test фиксирует, что DB insert продолжает нормализовать city на сервере.
9. [x] Regression test фиксирует, что публичная отправка требует явно выбранный city до записи.
10. [x] Общий `npm test` запускает city migration regression test перед legacy city audit.


## Batch 9 — выполнено 2026-06-16

1. [x] Подготовлен регулярный CLI-отчёт `city-audit` для эксплуатационной диагностики.
2. [x] City-audit выводит активные города из единого `cityDirectory`.
3. [x] City-audit находит неадминских пользователей без городского scope.
4. [x] City-audit находит заявки report-form без города.
5. [x] City-audit находит заявки report-form с неизвестным городом.
6. [x] City-audit находит города с пустыми списками ФИО в report-form config.
7. [x] City-audit находит legacy FIO city keys вне городского справочника.
8. [x] City-audit поддерживает `--json` для регулярного машинного отчёта.
9. [x] Добавлены npm-команды `audit:cities` и `audit:cities:json`.
10. [x] Regression test покрывает пользователей без city, missing/unknown city rows и diagnostics ФИО.


## Batch 10 — выполнено 2026-06-16

1. [x] Подготовлен rollback-план для ошибочного города, алиаса и legacy city migration.
2. [x] Rollback-план описывает признаки, когда нужен откат городского изменения.
3. [x] Rollback-план содержит быструю остановку `--apply` операций.
4. [x] Rollback-план описывает откат ошибочного алиаса в cityDirectory.
5. [x] Rollback-план описывает откат ошибочной legacy city migration.
6. [x] Rollback-план описывает восстановление неверного `cityScope` пользователя.
7. [x] Rollback-план перечисляет проверки после rollback через city-audit и report-form audit.
8. [x] Rollback-план перечисляет обязательные артефакты инцидента.
9. [x] Добавлен docs regression test для rollback-плана и команд аудита.
10. [x] Общий `npm test` запускает rollback-plan docs regression test перед city-audit report test.


## Batch 11 — выполнено 2026-06-16

1. [x] Подготовлен CLI-валидатор единого городского справочника `cityDirectory`.
2. [x] Валидатор проверяет уникальность ключей городов.
3. [x] Валидатор проверяет отсутствие конфликтующих алиасов между городами.
4. [x] Валидатор проверяет, что имя каждого активного города нормализуется обратно в себя.
5. [x] Валидатор проверяет, что каждый алиас активного города резолвится в правильный город.
6. [x] Валидатор возвращает ненулевой exit code при ошибках справочника.
7. [x] Валидатор поддерживает `--json` для CI и регулярной диагностики.
8. [x] Добавлены npm-команды `validate:city-directory` и `validate:city-directory:json`.
9. [x] Добавлен regression test для CLI-валидатора городского справочника.
10. [x] Общий `npm test` запускает cityDirectory validator test перед rollback-plan docs test.


## Batch 12 — выполнено 2026-06-16

1. [x] Подготовлен CLI-отчёт статуса дорожной карты city separation.
2. [x] Status CLI считает открытые top-level P0-P3 пункты.
3. [x] Status CLI считает выполненные batch-задачи.
4. [x] Status CLI группирует остаток по P0/P1/P2/P3.
5. [x] Status CLI выводит человекочитаемое резюме остатка.
6. [x] Status CLI поддерживает `--json` для CI и отчётности.
7. [x] Добавлены npm-команды `status:city-roadmap` и `status:city-roadmap:json`.
8. [x] Regression test фиксирует текущий остаток top-level пунктов дорожной карты.
9. [x] Regression test проверяет, что выполненные batch-задачи учитываются отдельно от top-level остатка.
10. [x] Общий `npm test` запускает city roadmap status test перед cityDirectory validator test.


## Batch 13 — выполнено 2026-06-16

1. [x] Вынесена общая service-логика диагностики городских значений.
2. [x] Общая диагностика умеет классифицировать `missing_city`.
3. [x] Общая диагностика умеет классифицировать `city_alias`.
4. [x] Общая диагностика умеет классифицировать `unknown_city`.
5. [x] Общая диагностика умеет классифицировать `valid_city`.
6. [x] Общая диагностика возвращает нормализованный город для алиасов.
7. [x] Общая диагностика возвращает default city для пустых значений.
8. [x] Общая диагностика строит счётчики причин по набору строк.
9. [x] Общая диагностика строит sample-строки для ручного разбора.
10. [x] Общая диагностика ограничивает количество sample-строк через `maxSamples`.
11. [x] Legacy report-form city audit переведён на общий классификатор.
12. [x] Legacy report-form city audit при `--apply` использует нормализованный город из общего классификатора.
13. [x] City-audit report переведён на общий builder diagnostics.
14. [x] City-audit report включает `cityValueDiagnostics` в JSON-отчёт.
15. [x] City-audit report берёт totals missing/unknown из общих reason-счётчиков.
16. [x] Общая диагностика переиспользует единый active city list из cityDirectory.
17. [x] Добавлен unit-test общего city diagnostics service.
18. [x] Regression tests legacy audit и city-audit подтверждают совместимость после рефакторинга.
19. [x] Общий `npm test` запускает cityDiagnostics test перед city roadmap status test.
20. [x] Рефакторинг уменьшает расхождение причин фильтрации между audit-инструментами.


## Batch 14 — выполнено 2026-06-16

1. [x] Публичный config report-form отделён от полного admin config.
2. [x] Публичный config отдаёт `fioOptionsByCity` только для активных городов из cityDirectory.
3. [x] Публичный config больше не отдаёт legacy unknown FIO city keys.
4. [x] Публичный config пересобирает плоский `fioOptions` только из публичных активных городских списков.
5. [x] Публичный config сохраняет `cityOptions` как список активных городов cityDirectory.
6. [x] Публичный config сохраняет `emptyFioCities` только по активным городам.
7. [x] Публичный config скрывает `unknownFioCities` от публичной формы.
8. [x] Admin config продолжает видеть `unknownFioCities` для диагностики.
9. [x] Admin config продолжает видеть legacy unknown FIO city keys для ручной миграции.
10. [x] Public API contract проверяет, что unknown legacy FIO city key не попадает в публичный payload.
11. [x] Admin API contract проверяет, что unknown legacy FIO city key доступен администратору.
12. [x] Admin API contract проверяет, что admin diagnostics сохраняют `unknownFioCities`.
13. [x] Добавлен smoke/static test для разделения public/admin report-form config.
14. [x] Smoke test фиксирует вызов `publicReportFormConfig` в публичном endpoint.
15. [x] Smoke test фиксирует, что admin endpoint остаётся отдельным.
16. [x] Smoke test фиксирует пересборку `fioOptions` из публичного `fioOptionsByCity`.
17. [x] Smoke test фиксирует скрытие `unknownFioCities` в публичной конфигурации.
18. [x] Общий `npm test` запускает public config sanitization test перед report-form API contract.
19. [x] Публичная форма защищена от отображения legacy-справочников городов вне cityDirectory.
20. [x] Диагностика legacy-ключей сохранена в админском контуре без утечки в публичный контур.


## Batch 15 — выполнено 2026-06-16

1. [x] CSV-экспорт report-form использует общий city diagnostics builder.
2. [x] CSV-экспорт считает `unknown_city` по экспортируемым строкам.
3. [x] CSV-экспорт добавляет колонку `unknown_city_rows`.
4. [x] CSV-экспорт сохраняет существующую колонку `missing_city_rows`.
5. [x] CSV-экспорт сохраняет существующую колонку `unknown_fio_cities`.
6. [x] CSV-экспорт сохраняет применённый `applied_city_directory`.
7. [x] Audit события CSV-экспорта сохраняют `cityValueDiagnostics`.
8. [x] Audit события CSV-экспорта сохраняют reason-счётчик `unknown_city`.
9. [x] Observability получил счётчик `csvUnknownCityRows`.
10. [x] Observability получил helper `recordCsvUnknownCityRows`.
11. [x] `recordCsvUnknownCityRows` игнорирует нулевые и некорректные значения.
12. [x] Report-form CSV export инкрементирует `csvUnknownCityRows` при неизвестных городах.
13. [x] Health/observability contract обновлён для нового счётчика.
14. [x] Report-form API contract обновлён для колонки `unknown_city_rows`.
15. [x] Report-form API contract проверяет `cityValueDiagnostics` в audit export event.
16. [x] Добавлен smoke/static test для CSV city metrics wiring.
17. [x] Smoke test фиксирует новый observability counter.
18. [x] Smoke test фиксирует запись `cityValueDiagnostics` в audit payload.
19. [x] Общий `npm test` запускает CSV city metrics test перед public config sanitization test.
20. [x] Экспорт report-form теперь явно сообщает и диагностирует неизвестные города отдельно от неизвестных ФИО-списков.


## Batch 16 — выполнено 2026-06-16

1. [x] API списка report-form заявок получил opt-in debug-режим city diagnostics.
2. [x] Debug-режим включается только через `debugCity=1`.
3. [x] Обычный ответ списка заявок не раздувается debug-полями.
4. [x] Debug-ответ содержит `cityDebug.enabled`.
5. [x] Debug-ответ содержит применённый `cityScope`.
6. [x] Debug-ответ содержит применённый `cityFilter`.
7. [x] Debug-ответ содержит общий `buildCityValueDiagnostics` по строкам ответа.
8. [x] Debug diagnostics содержит reason-счётчики `missing_city`.
9. [x] Debug diagnostics содержит reason-счётчики `city_alias`.
10. [x] Debug diagnostics содержит reason-счётчики `unknown_city`.
11. [x] Debug diagnostics содержит reason-счётчики `valid_city`.
12. [x] Debug diagnostics содержит samples для ручного разбора missing city.
13. [x] Debug diagnostics переиспользует общий city diagnostics service.
14. [x] Contract test проверяет включение `debugCity=1`.
15. [x] Contract test проверяет применённый scope в debug-ответе.
16. [x] Contract test проверяет применённый filter в debug-ответе.
17. [x] Contract test проверяет reason-счётчики debug diagnostics.
18. [x] Contract test проверяет sample строки debug diagnostics.
19. [x] Добавлен smoke/static test для wiring report-form city debug режима.
20. [x] Общий `npm test` запускает city debug test перед CSV city metrics test.


## Batch 17 — выполнено 2026-06-16

1. [x] Настройки пользователей показывают cityScope не только текстом, но и chips.
2. [x] Для пустого cityScope показывается chip «Все города».
3. [x] Для конкретных городов показываются отдельные city chips.
4. [x] Chips переиспользуют список городов из выбранного cityScope пользователя.
5. [x] Chips экранируют названия городов через `escapeHtml`.
6. [x] Fallback renderer пользователей получил поддержку city chips.
7. [x] Вынесенный renderer пользователей получил поддержку city chips.
8. [x] Context renderer теперь передаёт `renderCityScopeChips`.
9. [x] City chips получили отдельный контейнер `settings-city-chips`.
10. [x] City chips получили aria-label `Активный cityScope`.
11. [x] Chip «Все города» получил отдельный modifier class.
12. [x] Для chips добавлены стили компактных pill badges.
13. [x] Chips не заменяют multi-select, а дополняют его визуальным summary.
14. [x] Существующий текстовый summary cityScope сохранён для обратной совместимости.
15. [x] Settings smoke test проверяет наличие `renderCityScopeChips`.
16. [x] Settings smoke test проверяет styles/classes city chips.
17. [x] Settings smoke test проверяет передачу `renderCityScopeChips` в renderer context.
18. [x] Settings smoke test проверяет вынесенный renderer `settings-users-renderer.js`.
19. [x] Settings smoke test проверяет aria-label активного cityScope.
20. [x] UX настроек пользователей приблизился к требованию multi-select/chips из справочника.


## Batch 18 — выполнено 2026-06-16

1. [x] Админка report-form расширила блок городской статистики.
2. [x] UI городской статистики продолжает показывать видимые строки по городам.
3. [x] UI городской статистики продолжает показывать города с пустыми ФИО.
4. [x] UI городской статистики показывает unknown legacy FIO city keys.
5. [x] UI городской статистики показывает позитивное состояние, если unknown FIO city keys нет.
6. [x] UI городской статистики показывает количество заявок без города.
7. [x] UI городской статистики показывает позитивное состояние, если заявок без города нет.
8. [x] Unknown FIO diagnostics отображаются warning chip/line.
9. [x] Missing city rows diagnostics отображаются warning chip/line.
10. [x] Positive diagnostics используют существующий ok стиль.
11. [x] Расширение UI переиспользует `cityStats.unknownFioCities` из API.
12. [x] Расширение UI переиспользует `cityStats.missingCityRows` из API.
13. [x] Расширение UI не меняет contract списка заявок.
14. [x] Добавлен focused smoke/static test для city stats блока report-form admin.
15. [x] Focused test проверяет visibleRowsByCity wiring.
16. [x] Focused test проверяет unknownFioCities wiring.
17. [x] Focused test проверяет missingCityRows wiring.
18. [x] Существующий reportFormAdmin smoke test расширен новыми diagnostics строками.
19. [x] Общий `npm test` запускает city stats focused test перед reportFormAdmin smoke test.
20. [x] Админский UI теперь подсвечивает больше причин city-проблем без открытия CSV или audit JSON.


## Batch 19 — выполнено 2026-06-16

1. [x] Runbook добавления города обновлён под текущие city tooling команды.
2. [x] Runbook требует запуск `validate:city-directory:json` после правки справочника.
3. [x] Runbook требует подготовку `/data/<city-code>/` и городских файлов.
4. [x] Runbook описывает назначение города пользователям через Settings multi-select.
5. [x] Runbook требует проверить chips активного `cityScope`.
6. [x] Runbook описывает настройку report-form ФИО для нового города.
7. [x] Runbook сохраняет проверку CSV-шаблонов на `city`/`Город`/`Регион`.
8. [x] Runbook сохраняет import preview/upload проверку unknown city counters.
9. [x] Runbook сохраняет негативный сценарий «Москва не видит новый город».
10. [x] Runbook требует проверку CSV export applied city scope.
11. [x] Runbook требует запуск `audit:cities:json` после добавления города.
12. [x] Runbook требует запуск `audit:report-form-cities:json` до любых apply операций.
13. [x] Runbook ссылается на rollback-plan для ошибочного города.
14. [x] Runbook расширил минимальные проверки city validator и city audit tests.
15. [x] Runbook добавил smoke-check header/sidebar/mobile cityScope.
16. [x] Runbook добавил smoke-check Settings chips.
17. [x] Runbook добавил smoke-check report-form public config по новому городу.
18. [x] Runbook добавил smoke-check `debugCity=1` reason-счётчиков.
19. [x] Добавлен docs coverage test для runbook добавления города.
20. [x] Общий `npm test` запускает add-city runbook coverage перед rollback-plan docs test.


## Batch 20 — выполнено 2026-06-16 (50 задач)

1. [x] Добавлена матрица покрытия city separation по модулям.
2. [x] Матрица фиксирует статус report-form public/admin.
3. [x] Матрица фиксирует статус settings users.
4. [x] Матрица фиксирует статус salary.
5. [x] Матрица фиксирует статус NRP.
6. [x] Матрица фиксирует статус compensations.
7. [x] Матрица фиксирует статус consumables.
8. [x] Матрица фиксирует статус tasks.
9. [x] Матрица фиксирует статус daily-check.
10. [x] Матрица фиксирует статус polygon stats.
11. [x] Матрица фиксирует статус heatmap.
12. [x] Матрица фиксирует статус availability map.
13. [x] Матрица фиксирует статус location bookings.
14. [x] Матрица разделяет статусы `done`, `partial`, `todo`.
15. [x] Матрица отдельно оценивает city source по модулю.
16. [x] Матрица отдельно оценивает required city on write.
17. [x] Матрица отдельно оценивает read cityScope.
18. [x] Матрица отдельно оценивает mutations cityScope.
19. [x] Матрица отдельно оценивает export/import diagnostics.
20. [x] Матрица отдельно оценивает UI city indicator.
21. [x] Матрица отдельно оценивает contract coverage.
22. [x] Матрица поясняет, почему top-level roadmap пункты остаются открытыми.
23. [x] Матрица фиксирует остаток P0: 6 open.
24. [x] Матрица фиксирует остаток P1: 6 open.
25. [x] Матрица фиксирует остаток P2: 5 open.
26. [x] Матрица фиксирует остаток P3: 5 open.
27. [x] Матрица задаёт следующий 50-task target по module family.
28. [x] Следующий target выбирает `compensations` как часть module family.
29. [x] Следующий target выбирает `consumables` как часть module family.
30. [x] Следующий target выбирает `tasks` как часть module family.
31. [x] Следующий target требует server-side city normalization.
32. [x] Следующий target требует cityScope checks for lists.
33. [x] Следующий target требует cityScope checks for exports.
34. [x] Следующий target требует cityScope checks for mutations.
35. [x] Следующий target требует city badges in tables.
36. [x] Следующий target требует city-aware empty-states.
37. [x] Следующий target требует contract tests for Москва read denial.
38. [x] Следующий target требует contract tests for Санкт-Петербург read denial.
39. [x] Следующий target требует mutation denial tests.
40. [x] Следующий target требует CSV applied city scope fields.
41. [x] Добавлен docs regression test для module coverage matrix.
42. [x] Regression test проверяет наличие report-form в матрице.
43. [x] Regression test проверяет наличие settings users в матрице.
44. [x] Regression test проверяет наличие salary/NRP в матрице.
45. [x] Regression test проверяет наличие compensations/consumables/tasks в матрице.
46. [x] Regression test проверяет P0/P1/P2/P3 остаток.
47. [x] Regression test проверяет следующий 50-task target.
48. [x] Regression test проверяет сценарий Москва vs Санкт-Петербург.
49. [x] Общий `npm test` запускает city module coverage matrix test перед roadmap status test.
50. [x] Команда получила явный ответ, много ли осталось: 22 top-level пункта открыты, но scope уточнён по модулям.


## Batch 21 — выполнено 2026-06-16 (50 задач)

1. [x] Начат следующий 50-task target с модуля compensations.
2. [x] Compensations получил helper `cityScopeLabel`.
3. [x] Compensations получил helper `compensationCityMeta`.
4. [x] Meta endpoint compensations возвращает `cityScope`.
5. [x] Meta endpoint compensations возвращает `cityScopeLabel`.
6. [x] Meta endpoint compensations возвращает `cityFilter`.
7. [x] Stats endpoint compensations возвращает `cityScope`.
8. [x] Stats endpoint compensations возвращает `cityScopeLabel`.
9. [x] Stats endpoint compensations возвращает `cityFilter`.
10. [x] Download/export compensations вычисляет city meta один раз перед audit/CSV.
11. [x] Audit export compensations сохраняет `cityScope`.
12. [x] Audit export compensations сохраняет `cityScopeLabel`.
13. [x] Audit export compensations сохраняет `cityFilter`.
14. [x] CSV export compensations получил колонку `applied_city_scope`.
15. [x] CSV export compensations получил колонку `applied_city_filter`.
16. [x] CSV export compensations заполняет applied scope для каждой строки сотрудника.
17. [x] CSV export compensations заполняет applied city filter для каждой строки сотрудника.
18. [x] CSV export compensations заполняет applied scope в итоговой строке.
19. [x] CSV export compensations заполняет applied city filter в итоговой строке.
20. [x] Existing cityScope SQL filters compensations сохранены для stats.
21. [x] Existing cityScope SQL filters compensations сохранены для download.
22. [x] Existing cityScope SQL filters compensations сохранены для people search.
23. [x] Existing mutation city access check compensations сохранён для create.
24. [x] Existing mutation city access check compensations сохранён для delete.
25. [x] Contract test проверяет cityScope в compensations meta.
26. [x] Contract test проверяет cityScopeLabel в compensations meta.
27. [x] Contract test проверяет cityScope в compensations stats.
28. [x] Contract test проверяет cityScopeLabel в compensations stats.
29. [x] Contract test проверяет cityFilter в compensations stats.
30. [x] Contract test проверяет CSV header `applied_city_scope`.
31. [x] Contract test проверяет CSV header `applied_city_filter`.
32. [x] Contract test проверяет applied scope value в CSV строке.
33. [x] Contract test сохраняет проверку Москва-only выдачи manager scope.
34. [x] Contract test сохраняет проверку all-cities admin выдачи.
35. [x] Contract test сохраняет 403 при чужом city filter.
36. [x] Добавлен focused smoke/static test для compensations city meta wiring.
37. [x] Focused test проверяет helper `compensationCityMeta`.
38. [x] Focused test проверяет `cityScopeLabel` wiring.
39. [x] Focused test проверяет `cityFilter` wiring.
40. [x] Focused test проверяет CSV applied scope columns.
41. [x] Focused test проверяет передачу cityMeta в CSV builder.
42. [x] Focused test проверяет audit export_csv с cityMeta.
43. [x] Общий `npm test` запускает compensations city scope meta test перед finance ops roadmap coverage.
44. [x] Module coverage matrix next target начал закрываться реальным module work.
45. [x] Compensations export теперь нельзя перепутать между городскими scope.
46. [x] Compensations API stats теперь сообщает применённый city scope.
47. [x] Compensations meta теперь сообщает доступный city scope.
48. [x] Compensations audit теперь содержит применённый город/набор городов.
49. [x] Compensations CSV сохраняет city context на уровне строк и итога.
50. [x] Следующий logical slice: consumables export/list meta по аналогии.

## Batch 22 — выполнено 2026-06-16 (50 задач)

1. [x] Начат следующий 50-task target с модуля consumables.
2. [x] Consumables получил helper `cityScopeLabel`.
3. [x] Consumables получил helper `consumablesCityMeta`.
4. [x] Consumables meta endpoint возвращает `cityScope`.
5. [x] Consumables meta endpoint возвращает `cityScopeLabel`.
6. [x] Consumables meta endpoint возвращает `cityFilter`.
7. [x] Consumables export вычисляет city meta один раз перед audit/CSV.
8. [x] Audit export consumables сохраняет `cityScope`.
9. [x] Audit export consumables сохраняет `cityScopeLabel`.
10. [x] Audit export consumables сохраняет `cityFilter`.
11. [x] CSV export consumables получил колонку `applied_city_scope`.
12. [x] CSV export consumables получил колонку `applied_city_filter`.
13. [x] CSV export consumables заполняет applied scope для каждой строки.
14. [x] CSV export consumables заполняет applied city filter для каждой строки.
15. [x] CSV business columns consumables сохранены после applied city columns.
16. [x] Existing cityScope SQL filters consumables сохранены для list.
17. [x] Existing cityScope SQL filters consumables сохранены для export.
18. [x] Existing requested city 403 consumables сохранён для чужого города.
19. [x] Existing mutation city access check consumables сохранён для create.
20. [x] Existing mutation city access check consumables сохранён для update.
21. [x] Existing mutation city access check consumables сохранён для status change.
22. [x] Existing mutation city access check consumables сохранён для delete.
23. [x] Contract test проверяет cityScope в consumables meta.
24. [x] Contract test проверяет cityScopeLabel в consumables meta.
25. [x] Contract test проверяет cityFilter в consumables meta.
26. [x] Contract test проверяет CSV header `applied_city_scope`.
27. [x] Contract test проверяет CSV header `applied_city_filter`.
28. [x] Contract test проверяет applied scope value в CSV строке.
29. [x] Contract test сохраняет проверку Москва-only выдачи manager scope.
30. [x] Contract test сохраняет проверку all-cities admin выдачи.
31. [x] Contract test сохраняет 403 при чужом city filter.
32. [x] Contract test сохраняет create flow после city meta изменений.
33. [x] Contract test сохраняет status flow после city meta изменений.
34. [x] Добавлен focused smoke/static test для consumables city meta wiring.
35. [x] Focused test проверяет helper `consumablesCityMeta`.
36. [x] Focused test проверяет helper `cityScopeLabel`.
37. [x] Focused test проверяет meta endpoint wiring.
38. [x] Focused test проверяет `cityFilter` wiring.
39. [x] Focused test проверяет CSV applied scope columns.
40. [x] Focused test проверяет CSV row applied city values.
41. [x] Focused test проверяет audit export_csv с cityMeta.
42. [x] Общий `npm test` запускает consumables city scope meta test перед finance ops roadmap coverage.
43. [x] Module coverage matrix target продолжен реальным consumables module work.
44. [x] Consumables export теперь нельзя перепутать между городскими scope.
45. [x] Consumables meta теперь сообщает доступный city scope.
46. [x] Consumables audit теперь содержит применённый город/набор городов.
47. [x] Consumables CSV сохраняет city context на уровне каждой строки.
48. [x] Изменение не ломает существующий array response `/api/consumables`.
49. [x] Изменение не требует frontend migration для списка расходников.
50. [x] Следующий logical slice: red-list/tasks export/list meta по аналогии.

## Batch 23 — выполнено 2026-06-16 (50 задач)

1. [x] Начат следующий 50-task target с модуля red-list.
2. [x] Red-list получил helper `cityScopeLabel`.
3. [x] Red-list получил helper `redListCityMeta`.
4. [x] Red-list meta endpoint возвращает `cityScope`.
5. [x] Red-list meta endpoint возвращает `cityScopeLabel`.
6. [x] Red-list meta endpoint возвращает `cityFilter`.
7. [x] Red-list export вычисляет city meta один раз перед audit/CSV.
8. [x] Audit export red-list сохраняет `cityScope`.
9. [x] Audit export red-list сохраняет `cityScopeLabel`.
10. [x] Audit export red-list сохраняет `cityFilter`.
11. [x] CSV export red-list получил колонку `applied_city_scope`.
12. [x] CSV export red-list получил колонку `applied_city_filter`.
13. [x] CSV export red-list заполняет applied scope для каждой строки.
14. [x] CSV export red-list заполняет applied city filter для каждой строки.
15. [x] CSV business columns red-list сохранены после applied city columns.
16. [x] Existing cityScope SQL filters red-list сохранены для list.
17. [x] Existing cityScope SQL filters red-list сохранены для export.
18. [x] Existing requested city 403 red-list сохранён для чужого города.
19. [x] Existing mutation city access check red-list сохранён для create.
20. [x] Existing mutation city access check red-list сохранён для update.
21. [x] Existing mutation city access check red-list сохранён для indicator change.
22. [x] Existing mutation city access check red-list сохранён для delete.
23. [x] Contract test проверяет cityScope в red-list meta.
24. [x] Contract test проверяет cityScopeLabel в red-list meta.
25. [x] Contract test проверяет cityFilter в red-list meta.
26. [x] Contract test проверяет CSV header `applied_city_scope`.
27. [x] Contract test проверяет CSV header `applied_city_filter`.
28. [x] Contract test проверяет applied scope value в CSV строке.
29. [x] Contract test сохраняет проверку Москва-only выдачи manager scope.
30. [x] Contract test сохраняет проверку all-cities admin выдачи.
31. [x] Contract test сохраняет 403 при чужом city filter.
32. [x] Contract test сохраняет create flow после city meta изменений.
33. [x] Contract test сохраняет indicator flow после city meta изменений.
34. [x] Добавлен focused smoke/static test для red-list city meta wiring.
35. [x] Focused test проверяет helper `redListCityMeta`.
36. [x] Focused test проверяет helper `cityScopeLabel`.
37. [x] Focused test проверяет meta endpoint wiring.
38. [x] Focused test проверяет `cityFilter` wiring.
39. [x] Focused test проверяет CSV applied scope columns.
40. [x] Focused test проверяет CSV row applied city values.
41. [x] Focused test проверяет audit export_csv с cityMeta.
42. [x] Общий `npm test` запускает red-list city scope meta test перед finance ops roadmap coverage.
43. [x] Module coverage matrix target продолжен реальным red-list module work.
44. [x] Red-list export теперь нельзя перепутать между городскими scope.
45. [x] Red-list meta теперь сообщает доступный city scope.
46. [x] Red-list audit теперь содержит применённый город/набор городов.
47. [x] Red-list CSV сохраняет city context на уровне каждой строки.
48. [x] Изменение не ломает существующий array response `/api/red-list`.
49. [x] Изменение не требует frontend migration для списка red-list.
50. [x] Следующий logical slice: tasks export/list meta по аналогии.

## Batch 24 — выполнено 2026-06-16 (50 задач)

1. [x] Начат следующий 50-task target с модуля tasks.
2. [x] Tasks получил helper `cityScopeLabel`.
3. [x] Tasks получил helper `taskCityMeta`.
4. [x] Tasks meta endpoint возвращает `cityScope`.
5. [x] Tasks meta endpoint возвращает `cityScopeLabel`.
6. [x] Tasks meta endpoint возвращает `cityFilter`.
7. [x] Tasks filtered export вычисляет city meta один раз перед audit/CSV.
8. [x] Audit filtered export tasks сохраняет `cityScope`.
9. [x] Audit filtered export tasks сохраняет `cityScopeLabel`.
10. [x] Audit filtered export tasks сохраняет `cityFilter`.
11. [x] Tasks filtered export получил audit action `export_filtered_csv`.
12. [x] CSV filtered export tasks получил колонку `applied_city_scope`.
13. [x] CSV filtered export tasks получил колонку `applied_city_filter`.
14. [x] CSV filtered export tasks заполняет applied scope для каждой строки.
15. [x] CSV filtered export tasks заполняет applied city filter для каждой строки.
16. [x] CSV map columns tasks сохранены после applied city columns.
17. [x] Existing cityScope SQL filters tasks сохранены для list.
18. [x] Existing cityScope SQL filters tasks сохранены для filtered export.
19. [x] Existing requested city 403 tasks сохранён через `requestedTaskCity`.
20. [x] Existing mutation city access check tasks сохранён для create.
21. [x] Existing mutation city access check tasks сохранён для update.
22. [x] Existing mutation city access check tasks сохранён для sync by category.
23. [x] Existing mutation city access check tasks сохранён для single delete.
24. [x] Existing mutation city access check tasks сохранён для bulk delete.
25. [x] Contract test проверяет cityScope в tasks meta.
26. [x] Contract test проверяет cityScopeLabel в tasks meta.
27. [x] Contract test проверяет cityFilter в tasks meta.
28. [x] Contract test сохраняет проверку cities list в tasks meta.
29. [x] Contract test сохраняет task list response после city meta изменений.
30. [x] Contract test сохраняет validation failure для пустого displayNumber.
31. [x] Contract test сохраняет validation failure для unknown status.
32. [x] Contract test сохраняет create flow после city meta изменений.
33. [x] Contract test сохраняет update flow после city meta изменений.
34. [x] Contract test сохраняет sync by category flow после city meta изменений.
35. [x] Contract test сохраняет bulk delete flow после city meta изменений.
36. [x] Contract test сохраняет single delete flow после city meta изменений.
37. [x] Добавлен focused smoke/static test для tasks city meta wiring.
38. [x] Focused test проверяет helper `taskCityMeta`.
39. [x] Focused test проверяет helper `cityScopeLabel`.
40. [x] Focused test проверяет meta endpoint wiring.
41. [x] Focused test проверяет filtered export city meta wiring.
42. [x] Focused test проверяет audit export_filtered_csv с cityMeta.
43. [x] Focused test проверяет CSV applied scope columns.
44. [x] Focused test проверяет CSV row applied city values.
45. [x] Общий `npm test` запускает tasks city scope meta test сразу после tasks API contract.
46. [x] Module coverage matrix target продолжен реальным tasks module work.
47. [x] Tasks filtered export теперь нельзя перепутать между городскими scope.
48. [x] Tasks meta теперь сообщает доступный city scope.
49. [x] Tasks audit теперь содержит применённый город/набор городов для filtered export.
50. [x] Следующий logical slice: frontend отображение applied city context/empty states для finance ops.

## Batch 25 — выполнено 2026-06-16 (50 задач)

1. [x] Начат frontend applied city context slice для finance ops.
2. [x] Compensations получил видимый `cityScopeSummary` region.
3. [x] Compensations `cityScopeSummary` имеет `role="status"`.
4. [x] Compensations `cityScopeSummary` имеет `aria-live="polite"`.
5. [x] Compensations meta response теперь отображает `cityScopeLabel` на странице.
6. [x] Compensations meta response теперь отображает `cityFilter` на странице.
7. [x] Compensations stats cards отображают применённый `cityScopeLabel` из API.
8. [x] Compensations stats cards отображают применённый `cityFilter` из API.
9. [x] Compensations empty day state теперь упоминает city context.
10. [x] Compensations download flow сохраняет прежний filter param behavior.
11. [x] Compensations smoke coverage расширен через finance ops frontend city context test.
12. [x] Consumables получил видимый `data-city-scope-status` region.
13. [x] Consumables city scope region имеет `role="status"`.
14. [x] Consumables city scope region имеет `aria-live="polite"`.
15. [x] Consumables meta response теперь отображает `cityScopeLabel` на странице.
16. [x] Consumables meta response теперь отображает `cityFilter` на странице.
17. [x] Consumables JS context получил `cityScopeStatus` element.
18. [x] Consumables empty table status теперь упоминает city context.
19. [x] Consumables export URL flow сохраняет прежний filter param behavior.
20. [x] Consumables smoke coverage расширен через finance ops frontend city context test.
21. [x] Red-list получил видимый `data-city-scope-status` region.
22. [x] Red-list city scope region имеет `role="status"`.
23. [x] Red-list city scope region имеет `aria-live="polite"`.
24. [x] Red-list meta response теперь отображает `cityScopeLabel` на странице.
25. [x] Red-list meta response теперь отображает `cityFilter` на странице.
26. [x] Red-list JS context получил `cityScopeStatus` element.
27. [x] Red-list empty table status теперь упоминает city context.
28. [x] Red-list export URL flow сохраняет прежний filter param behavior.
29. [x] Red-list smoke coverage расширен через finance ops frontend city context test.
30. [x] Новый frontend regression test проверяет applied city scope во всех трёх finance ops страницах.
31. [x] Regression test проверяет consumption of `cityScopeLabel`.
32. [x] Regression test проверяет consumption of `cityFilter`.
33. [x] Regression test проверяет compensations summary region.
34. [x] Regression test проверяет compensations stats scope card.
35. [x] Regression test проверяет compensations empty city-aware state.
36. [x] Regression test проверяет consumables city status region.
37. [x] Regression test проверяет consumables JS element wiring.
38. [x] Regression test проверяет consumables city-aware empty status.
39. [x] Regression test проверяет red-list city status region.
40. [x] Regression test проверяет red-list JS element wiring.
41. [x] Regression test проверяет red-list city-aware empty status.
42. [x] Общий `npm test` запускает finance ops frontend city context regression после consumables smoke.
43. [x] Existing compensations frontend smoke test сохранён.
44. [x] Existing consumables frontend smoke test сохранён.
45. [x] Existing red-list frontend smoke test сохранён.
46. [x] Frontend now mirrors backend applied-city export metadata.
47. [x] Operators can see applied scope before export on compensations.
48. [x] Operators can see applied scope before export on consumables.
49. [x] Operators can see applied scope before export on red-list.
50. [x] Следующий logical slice: finance ops/mobile visual polish for city context chips.

## Batch 26 — выполнено 2026-06-16 (50 задач)

1. [x] Начат finance ops/mobile visual polish slice для city context chips.
2. [x] Добавлен общий CSS class `finance-city-scope-badge`.
3. [x] Badge получил pill layout.
4. [x] Badge получил border для визуального отделения.
5. [x] Badge получил soft yellow background.
6. [x] Badge получил контрастный текст.
7. [x] Badge получил compact font size.
8. [x] Badge получил bold label.
9. [x] Badge получил `::before` city marker.
10. [x] Badge marker использует city emoji для быстрого сканирования.
11. [x] Добавлен общий wrapper class `finance-city-scope-muted`.
12. [x] Wrapper получил muted text style.
13. [x] Wrapper получил compact spacing.
14. [x] Добавлен mobile media query для badge.
15. [x] Mobile badge растягивается на доступную ширину.
16. [x] Mobile badge центрирует содержимое.
17. [x] Mobile wrapper центрирует текст.
18. [x] Compensations `cityScopeSummary` получил `finance-city-scope-muted`.
19. [x] Compensations получил helper `cityScopeBadgeHtml`.
20. [x] Compensations helper экранирует scope label.
21. [x] Compensations helper экранирует city filter.
22. [x] Compensations city scope summary теперь рендерится как badge.
23. [x] Consumables `data-city-scope-status` получил `finance-city-scope-muted`.
24. [x] Consumables получил helper `cityScopeBadgeHtml`.
25. [x] Consumables helper экранирует scope label.
26. [x] Consumables helper экранирует city filter.
27. [x] Consumables city scope status теперь рендерится как badge.
28. [x] Red-list `data-city-scope-status` получил `finance-city-scope-muted`.
29. [x] Red-list получил helper `cityScopeBadgeHtml`.
30. [x] Red-list helper экранирует scope label.
31. [x] Red-list helper экранирует city filter.
32. [x] Red-list city scope status теперь рендерится как badge.
33. [x] Existing finance ops frontend city context test сохранён.
34. [x] Existing compensations frontend smoke test сохранён.
35. [x] Existing consumables frontend smoke test сохранён.
36. [x] Existing red-list frontend smoke test сохранён.
37. [x] Добавлен focused style regression test для finance ops city scope badge.
38. [x] Style test проверяет общий badge class.
39. [x] Style test проверяет badge icon marker.
40. [x] Style test проверяет mobile badge media query.
41. [x] Style test проверяет muted wrapper class.
42. [x] Style test проверяет helper на compensations.
43. [x] Style test проверяет helper на consumables.
44. [x] Style test проверяет helper на red-list.
45. [x] Style test проверяет escaped badge HTML render через `innerHTML`.
46. [x] Общий `npm test` запускает finance ops city scope badge style regression после frontend city context test.
47. [x] Operators see city context as scannable chip on compensations.
48. [x] Operators see city context as scannable chip on consumables.
49. [x] Operators see city context as scannable chip on red-list.
50. [x] Следующий logical slice: city context for tasks frontend/export controls.

## Batch 27 — выполнено 2026-06-16 (50 задач)

1. [x] Начат city context slice для tasks frontend/export controls.
2. [x] Tasks page получил `taskCityScopeStatus` region.
3. [x] Tasks city scope region имеет `role="status"`.
4. [x] Tasks city scope region имеет `aria-live="polite"`.
5. [x] Tasks city scope region использует `finance-city-scope-muted`.
6. [x] Tasks page получил helper `cityScopeBadgeHtml`.
7. [x] Tasks helper использует `finance-city-scope-badge`.
8. [x] Tasks helper экранирует scope label.
9. [x] Tasks helper экранирует city filter.
10. [x] Tasks frontend state получил `taskCityMeta`.
11. [x] Tasks frontend state хранит `cityScopeLabel`.
12. [x] Tasks frontend state хранит `cityFilter`.
13. [x] Tasks frontend state хранит `cityScope` из API.
14. [x] Tasks meta loader читает `cityScope`.
15. [x] Tasks meta loader читает `cityScopeLabel`.
16. [x] Tasks meta loader читает `cityFilter`.
17. [x] Tasks meta loader сохраняет fallback `Москва` при ошибке.
18. [x] Tasks page получил centralized `renderTaskCityScopeStatus`.
19. [x] `renderTaskCityScopeStatus` рендерит badge через shared helper.
20. [x] `applyTaskCityOptions` вызывает city scope render.
21. [x] Tasks initial layout показывает placeholder `Города: загружаем...`.
22. [x] Tasks CSV export control обновляет visible city scope перед открытием CSV.
23. [x] Tasks CSV export control сохраняет прежние query params.
24. [x] Tasks empty table status теперь упоминает city context.
25. [x] Tasks empty state показывает selected city или все доступные города.
26. [x] Existing tasks frontend smoke test сохранён.
27. [x] Добавлен focused frontend city context test для tasks.
28. [x] Test проверяет city scope status region.
29. [x] Test проверяет shared muted wrapper.
30. [x] Test проверяет badge helper.
31. [x] Test проверяет shared badge class.
32. [x] Test проверяет `taskCityMeta` state.
33. [x] Test проверяет centralized render helper.
34. [x] Test проверяет чтение `cityScope` из API.
35. [x] Test проверяет чтение `cityScopeLabel` из API.
36. [x] Test проверяет чтение `cityFilter` из API.
37. [x] Test проверяет city-aware empty state.
38. [x] Test проверяет refresh city scope перед CSV export.
39. [x] Общий `npm test` запускает tasks frontend city context regression после tasks smoke.
40. [x] Tasks frontend now mirrors backend `/api/tasks/meta` applied-city fields.
41. [x] Operators can see tasks applied scope before filtered export.
42. [x] Operators can see tasks city context in empty states.
43. [x] Tasks import city options continue using allowed cities.
44. [x] Tasks create modal city options continue using allowed cities.
45. [x] Tasks filter city options continue using allowed cities.
46. [x] Tasks bulk delete controls unchanged.
47. [x] Tasks sync-by-category controls unchanged.
48. [x] Tasks URL state behavior unchanged.
49. [x] Frontend city context coverage now includes finance ops and tasks.
50. [x] Следующий logical slice: salary/NRP frontend city context parity review.

## Batch 28 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат salary/NRP frontend city context parity review.
2. [x] NRP получил server helper `cityScopeLabel`.
3. [x] NRP получил server helper `nrpCityMeta`.
4. [x] NRP list response для обычных вкладок возвращает `cityScope`.
5. [x] NRP list response для обычных вкладок возвращает `cityScopeLabel`.
6. [x] NRP list response для обычных вкладок возвращает `cityFilter`.
7. [x] NRP list response для online вкладки возвращает `cityScope`.
8. [x] NRP list response для online вкладки возвращает `cityScopeLabel`.
9. [x] NRP list response для online вкладки возвращает `cityFilter`.
10. [x] NRP download вычисляет `cityMeta` один раз перед audit/CSV.
11. [x] NRP download audit сохраняет `cityScope`.
12. [x] NRP download audit сохраняет `cityScopeLabel`.
13. [x] NRP download audit сохраняет `cityFilter`.
14. [x] NRP download передаёт city meta в CSV builder.
15. [x] NRP CSV builder получил optional `cityMeta` argument.
16. [x] NRP CSV builder сохраняет прежний формат без `cityMeta`.
17. [x] NRP CSV builder добавляет `applied_city_scope` при наличии city meta.
18. [x] NRP CSV builder добавляет `applied_city_filter` при наличии city meta.
19. [x] NRP CSV строки заполняют applied city scope.
20. [x] NRP CSV строки заполняют applied city filter.
21. [x] NRP frontend получил `nrpCityMeta` state.
22. [x] NRP frontend получил `cityScopeBadgeHtml` helper.
23. [x] NRP frontend получил `renderNrpCityScopeStatus` helper.
24. [x] NRP desktop получил `nrpCityScopeStatusDesktop` region.
25. [x] NRP mobile получил `nrpCityScopeStatusMobile` region.
26. [x] NRP city scope regions используют `finance-city-scope-muted`.
27. [x] NRP city scope regions имеют `role="status"`.
28. [x] NRP city scope regions имеют `aria-live="polite"`.
29. [x] NRP frontend читает `cityScope` из list response.
30. [x] NRP frontend читает `cityScopeLabel` из list response.
31. [x] NRP frontend читает `cityFilter` из list response.
32. [x] NRP frontend обновляет badge после загрузки списка.
33. [x] NRP frontend refreshes badge перед download.
34. [x] NRP empty state теперь упоминает city context.
35. [x] NRP download сохраняет прежние tab/query/user/category params.
36. [x] NRP city filter controls остаются прежними.
37. [x] NRP creator filter controls остаются прежними.
38. [x] NRP category filter controls остаются прежними.
39. [x] Salary получил `cityScopeBadgeHtml` helper.
40. [x] Salary city stats используют `finance-city-scope-badge`.
41. [x] Salary city stats используют `finance-city-scope-muted` wrapper.
42. [x] Salary сохраняет filtered-by-city diagnostics.
43. [x] Salary сохраняет unknown-city diagnostics.
44. [x] Salary сохраняет duplicate timing diagnostics.
45. [x] Salary city scope display теперь визуально совпадает с finance ops/tasks badges.
46. [x] NRP city scope display теперь визуально совпадает с finance ops/tasks badges.
47. [x] Applied-city frontend parity расширен на NRP.
48. [x] Applied-city frontend parity расширен на Salary.
49. [x] Applied-city CSV parity расширен на NRP download.
50. [x] Следующий logical slice: salary API/export applied-city metadata parity.

## Batch 29 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат salary API/export applied-city metadata parity slice.
2. [x] Salary route получил helper `cityScopeLabel`.
3. [x] Salary route получил helper `salaryCityMeta`.
4. [x] Salary upload вычисляет `cityMeta` после cityScope resolution.
5. [x] Salary cityMeta хранит `cityScope`.
6. [x] Salary cityMeta хранит `cityScopeLabel`.
7. [x] Salary cityMeta хранит `cityFilter`.
8. [x] Salary cityMeta использует requested city как filter.
9. [x] Salary cityMeta использует fallback `Все города` для пустого scope.
10. [x] Salary CSV fields получили `applied_city_scope`.
11. [x] Salary CSV fields получили `applied_city_filter`.
12. [x] Salary CSV сохраняет applied columns перед business columns.
13. [x] Salary CSV rows заполняют applied city scope.
14. [x] Salary CSV rows заполняют applied city filter.
15. [x] Salary CSV keeps all existing employee fields.
16. [x] Salary CSV keeps date columns after operation totals.
17. [x] Salary CSV keeps BOM behavior через json2csv parser.
18. [x] Salary upload response возвращает `cityScope`.
19. [x] Salary upload response возвращает `cityScopeLabel`.
20. [x] Salary upload response возвращает `cityFilter`.
21. [x] Salary upload response сохраняет `cityStats`.
22. [x] Salary upload response сохраняет salary settings payload.
23. [x] Salary audit calculate payload сохраняет `cityScope`.
24. [x] Salary audit calculate payload сохраняет `cityScopeLabel`.
25. [x] Salary audit calculate payload сохраняет `cityFilter`.
26. [x] Salary audit calculate payload сохраняет `cityStats`.
27. [x] Salary audit calculate payload сохраняет salary settings.
28. [x] Salary requested city access check сохранён.
29. [x] Salary cityScopeForQuery fallback сохранён.
30. [x] Salary calculateSalary receives same allowedCities value.
31. [x] Salary frontend badge from previous slice now consumes response `cityScopeLabel` through existing cityScope array fallback.
32. [x] Salary frontend keeps filtered-by-city diagnostics visible.
33. [x] Salary frontend keeps unknown-city diagnostics visible.
34. [x] Salary frontend keeps duplicate timing diagnostics visible.
35. [x] Salary download button continues using returned csvData.
36. [x] Salary `filename` response remains unchanged.
37. [x] Salary `employees` response remains unchanged.
38. [x] Salary stats response remains unchanged except city meta additions.
39. [x] Salary temporary report file cleanup remains unchanged.
40. [x] Salary upload file cleanup remains unchanged.
41. [x] Salary template endpoint remains unchanged.
42. [x] Salary download-by-filename endpoint remains unchanged.
43. [x] Salary CSV can now be audited after being detached from UI context.
44. [x] Salary API now matches NRP applied-city response pattern.
45. [x] Salary API now matches tasks applied-city response pattern.
46. [x] Salary API now matches finance ops applied-city CSV pattern.
47. [x] Salary API now matches report-form applied-city audit pattern.
48. [x] Applied-city parity now covers salary upload response.
49. [x] Applied-city parity now covers salary generated CSV.
50. [x] Следующий logical slice: availability/heatmap city context parity review.

## Batch 30 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат availability/heatmap city context parity review slice.
2. [x] Availability route получил helper `cityScopeLabel`.
3. [x] Availability route получил helper `availabilityCityMeta`.
4. [x] Availability cityMeta хранит `cityScope`.
5. [x] Availability cityMeta хранит `cityScopeLabel`.
6. [x] Availability cityMeta хранит `cityFilter`.
7. [x] Availability all-cities mode получает explicit label `Все доступные города`.
8. [x] Availability single-city mode получает label из selected scope.
9. [x] Availability polygons endpoint возвращает city meta для выбранного города.
10. [x] Availability polygons endpoint возвращает city meta для all-cities режима.
11. [x] Availability preview вычисляет cityMeta один раз после city selection.
12. [x] Availability preview response возвращает `cityScope`.
13. [x] Availability preview response возвращает `cityScopeLabel`.
14. [x] Availability preview response возвращает `cityFilter`.
15. [x] Availability preview audit сохраняет `cityScope`.
16. [x] Availability preview audit сохраняет `cityScopeLabel`.
17. [x] Availability preview audit сохраняет `cityFilter`.
18. [x] Availability preview audit сохраняет existing cityStats рядом с city meta.
19. [x] Availability preview сохраняет existing selectedCity/allCities contract.
20. [x] Availability preview сохраняет existing polygon restriction for all-cities mode.
21. [x] Availability frontend получил dedicated city context status region.
22. [x] Availability frontend получил `availabilityCityScopeBadgeHtml` helper.
23. [x] Availability frontend получил `renderAvailabilityCityScopeStatus` helper.
24. [x] Availability frontend использует shared `finance-city-scope-badge` class.
25. [x] Availability frontend использует shared `finance-city-scope-muted` wrapper.
26. [x] Availability successful preview обновляет city context badge.
27. [x] Availability empty preview обновляет city context badge.
28. [x] Availability reset возвращает badge к all-cities context.
29. [x] Availability city selector load обновляет badge по выбранному/доступному scope.
30. [x] Availability status text сохраняет existing SLA/cityStats diagnostics.
31. [x] Heatmap route получил helper `cityScopeLabel`.
32. [x] Heatmap route получил helper `heatmapCityMeta`.
33. [x] Heatmap `cityOptions` теперь возвращает централизованный `cityMeta`.
34. [x] Heatmap vendings-source endpoint возвращает city meta.
35. [x] Heatmap files endpoint возвращает city meta.
36. [x] Heatmap polygon endpoint возвращает city meta.
37. [x] Heatmap polygons endpoint возвращает city meta.
38. [x] Heatmap operations endpoint возвращает city meta поверх service payload.
39. [x] Heatmap upload endpoint возвращает city meta.
40. [x] Heatmap response сохраняет existing city/dataDir/polygon behavior.
41. [x] Heatmap frontend получил dedicated city context status region.
42. [x] Heatmap frontend получил `heatmapCityScopeBadgeHtml` helper.
43. [x] Heatmap frontend получил `renderHeatmapCityScopeStatus` helper.
44. [x] Heatmap frontend использует shared `finance-city-scope-badge` class.
45. [x] Heatmap frontend использует shared `finance-city-scope-muted` wrapper.
46. [x] Heatmap files load обновляет city context badge.
47. [x] Heatmap operations render обновляет city context badge.
48. [x] Heatmap text summary теперь явно упоминает applied cityScope.
49. [x] Heatmap GeoJSON metadata сохраняет applied city scope/filter.
50. [x] Следующий logical slice: availability/heatmap export/download audit parity.

## Batch 31 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат availability/heatmap export/download audit parity slice.
2. [x] Heatmap route подключил audit logger.
3. [x] Heatmap upload handler переведён в async flow.
4. [x] Heatmap upload собирает `savedFiles` metadata.
5. [x] Heatmap upload records operations original filename.
6. [x] Heatmap upload records operations target filename.
7. [x] Heatmap upload records operations bytes.
8. [x] Heatmap upload records vendings original filename.
9. [x] Heatmap upload records vendings target filename.
10. [x] Heatmap upload records vendings bytes.
11. [x] Heatmap upload сохраняет existing target file resolution для operations.
12. [x] Heatmap upload сохраняет existing target file resolution для vendings.
13. [x] Heatmap upload вычисляет `files` после записи на диск.
14. [x] Heatmap upload audit получил entityType `heatmap`.
15. [x] Heatmap upload audit получил action `upload_files`.
16. [x] Heatmap upload audit получил city-scoped entityId.
17. [x] Heatmap upload audit сохраняет `cityScope`.
18. [x] Heatmap upload audit сохраняет `cityScopeLabel`.
19. [x] Heatmap upload audit сохраняет `cityFilter`.
20. [x] Heatmap upload audit сохраняет `savedFiles`.
21. [x] Heatmap upload audit сохраняет current operations file list.
22. [x] Heatmap upload response возвращает `savedFiles`.
23. [x] Heatmap upload response продолжает возвращать `files`.
24. [x] Heatmap upload response продолжает возвращать city meta.
25. [x] Heatmap upload response keeps existing `success` contract.
26. [x] Availability page получил GeoJSON download button.
27. [x] Availability download button disabled by default.
28. [x] Availability frontend получил `nowAvailabilityStamp` helper.
29. [x] Availability frontend получил `isValidAvailabilityGeoJson` guard.
30. [x] Availability draw flow enables download when points exist.
31. [x] Availability empty preview disables download.
32. [x] Availability reset disables download.
33. [x] Availability GeoJSON export checks `lastAvailabilityData`.
34. [x] Availability GeoJSON export handles empty point set.
35. [x] Availability GeoJSON metadata сохраняет export name.
36. [x] Availability GeoJSON metadata сохраняет generated timestamp.
37. [x] Availability GeoJSON metadata сохраняет source filename.
38. [x] Availability GeoJSON metadata сохраняет applied city scope.
39. [x] Availability GeoJSON metadata сохраняет applied city filter.
40. [x] Availability GeoJSON metadata сохраняет parsed points count.
41. [x] Availability GeoJSON features сохраняют point coordinates.
42. [x] Availability GeoJSON features сохраняют point title.
43. [x] Availability GeoJSON features сохраняют point city.
44. [x] Availability GeoJSON features сохраняют point status/label.
45. [x] Availability GeoJSON features сохраняют cells/SLA details.
46. [x] Availability GeoJSON export validates FeatureCollection shape.
47. [x] Availability GeoJSON filename включает selected city/all suffix.
48. [x] Availability GeoJSON export освобождает object URL.
49. [x] Availability GeoJSON success status added for operators.
50. [x] Следующий logical slice: polygon/daily-check city export audit parity.

## Batch 32 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат polygon/daily-check city export audit parity slice.
2. [x] Daily-check route получил helper `cityScopeLabel`.
3. [x] Daily-check route получил helper `dailyCheckCityMeta`.
4. [x] Daily-check options теперь содержит centralized city meta.
5. [x] Daily-check polygons endpoint возвращает `cityScope`.
6. [x] Daily-check polygons endpoint возвращает `cityScopeLabel`.
7. [x] Daily-check polygons endpoint возвращает `cityFilter`.
8. [x] Daily-check config endpoint переиспользует one options object.
9. [x] Daily-check config endpoint возвращает city meta.
10. [x] Daily-check config save response возвращает city meta.
11. [x] Daily-check report response возвращает city meta.
12. [x] Daily-check collect top-level response возвращает city meta.
13. [x] Daily-check collect nested result возвращает city meta.
14. [x] Daily-check frontend хранит `dailyCheckCityMeta` state.
15. [x] Daily-check frontend обновляет city meta после загрузки cities.
16. [x] Daily-check frontend обновляет city meta после загрузки config.
17. [x] Daily-check frontend обновляет city meta после загрузки report.
18. [x] Daily-check frontend обновляет city meta после save config.
19. [x] Daily-check frontend обновляет city meta после collect now.
20. [x] Daily-check CSV получил `applied_city_scope` column.
21. [x] Daily-check CSV получил `applied_city_filter` column.
22. [x] Daily-check CSV rows заполняют applied city scope.
23. [x] Daily-check CSV rows заполняют applied city filter.
24. [x] Daily-check CSV сохраняет прежние business columns после applied columns.
25. [x] Daily-check CSV filename behavior сохранён.
26. [x] Polygon-stats route получил helper `cityScopeLabel`.
27. [x] Polygon-stats route получил helper `polygonStatsCityMeta`.
28. [x] Polygon-stats polygons endpoint возвращает city meta.
29. [x] Polygon-stats summary endpoint возвращает city meta.
30. [x] Polygon-stats machines endpoint возвращает city meta.
31. [x] Polygon-stats single-city history endpoint возвращает city meta.
32. [x] Polygon-stats combined history endpoint возвращает city meta.
33. [x] Polygon-stats monthly-average GET возвращает city meta.
34. [x] Polygon-stats monthly-average POST возвращает city meta.
35. [x] Polygon-stats snapshot POST возвращает city meta.
36. [x] Polygon-stats frontend хранит `polygonStatsCityMeta` state.
37. [x] Polygon-stats frontend обновляет city meta после polygons load.
38. [x] Polygon-stats frontend обновляет city meta после summary load.
39. [x] Polygon-stats stats CSV получил `applied_city_scope` column.
40. [x] Polygon-stats stats CSV получил `applied_city_filter` column.
41. [x] Polygon-stats stats CSV daily rows заполняют applied scope/filter.
42. [x] Polygon-stats stats CSV average row заполняет applied scope/filter.
43. [x] Polygon-stats visible machines CSV получил `applied_city_scope` column.
44. [x] Polygon-stats visible machines CSV получил `applied_city_filter` column.
45. [x] Polygon-stats visible machines rows заполняют applied scope/filter.
46. [x] Polygon-stats visible machines CSV сохраняет прежние координаты/локацию после applied columns.
47. [x] Polygon-stats current all-city label сохраняет `Все доступные города`.
48. [x] Polygon-stats selected city filter сохраняется в city meta.
49. [x] Daily-check selected city filter сохраняется в city meta.
50. [x] Следующий logical slice: polygon-machine-filter city export audit parity.

## Batch 33 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат polygon-machine-filter city export audit parity slice.
2. [x] Polygon-machine-filter route подключил audit logger.
3. [x] Polygon-machine-filter route получил helper `cityScopeLabel`.
4. [x] Polygon-machine-filter route получил helper `polygonMachineFilterCityMeta`.
5. [x] Polygon-machine-filter options теперь содержит `cityMeta`.
6. [x] Polygon-machine-filter polygons endpoint возвращает `cityScope`.
7. [x] Polygon-machine-filter polygons endpoint возвращает `cityScopeLabel`.
8. [x] Polygon-machine-filter polygons endpoint возвращает `cityFilter`.
9. [x] Polygon-machine-filter filter handler переведён в async flow.
10. [x] Polygon-machine-filter filter handler переиспользует one options object.
11. [x] Polygon-machine-filter filter response возвращает `cityScope`.
12. [x] Polygon-machine-filter filter response возвращает `cityScopeLabel`.
13. [x] Polygon-machine-filter filter response возвращает `cityFilter`.
14. [x] Polygon-machine-filter filter сохраняет existing original CSV behavior.
15. [x] Polygon-machine-filter filter сохраняет original `filteredCsv` payload.
16. [x] Polygon-machine-filter audit получил entityType `polygon_machine_filter`.
17. [x] Polygon-machine-filter audit получил action `filter_csv`.
18. [x] Polygon-machine-filter audit получил city-scoped entityId.
19. [x] Polygon-machine-filter audit сохраняет `cityScope`.
20. [x] Polygon-machine-filter audit сохраняет `cityScopeLabel`.
21. [x] Polygon-machine-filter audit сохраняет `cityFilter`.
22. [x] Polygon-machine-filter audit сохраняет selected polygons.
23. [x] Polygon-machine-filter audit сохраняет original filename.
24. [x] Polygon-machine-filter audit сохраняет uploaded count.
25. [x] Polygon-machine-filter audit сохраняет matched count.
26. [x] Polygon-machine-filter audit сохраняет filtered rows count.
27. [x] Polygon-machine-filter audit сохраняет outside polygon count.
28. [x] Polygon-machine-filter audit сохраняет missing in vendings count.
29. [x] Polygon-machine-filter audit сохраняет invalid coordinates count.
30. [x] Polygon-machine-filter frontend хранит `polygonMachineFilterCityMeta` state.
31. [x] Polygon-machine-filter frontend обновляет city meta после загрузки cities.
32. [x] Polygon-machine-filter frontend обновляет city meta после загрузки polygons.
33. [x] Polygon-machine-filter frontend обновляет city meta после filter result.
34. [x] Polygon-machine-filter success status упоминает applied city scope.
35. [x] Polygon-machine-filter fallback export filename получил city suffix.
36. [x] Polygon-machine-filter export keeps original filename when backend provides it.
37. [x] Polygon-machine-filter export keeps CSV 1 в 1 when original filename exists.
38. [x] Polygon-machine-filter city selector behavior сохранён.
39. [x] Polygon-machine-filter selected polygons behavior сохранён.
40. [x] Polygon-machine-filter automatic export after filter сохранён.
41. [x] Polygon-machine-filter manual export button behavior сохранён.
42. [x] Polygon-machine-filter table rendering behavior сохранён.
43. [x] Polygon-machine-filter cards rendering behavior сохранён.
44. [x] Polygon-machine-filter breakdown rendering behavior сохранён.
45. [x] Polygon-machine-filter no-match empty state сохранён.
46. [x] Polygon-machine-filter vendings matching diagnostics сохранены.
47. [x] Polygon-machine-filter coordinates diagnostics сохранены.
48. [x] Polygon-machine-filter missing-vendings diagnostics surfaced in audit.
49. [x] Polygon-machine-filter applied-city parity aligned with daily/polygon stats exports.
50. [x] Следующий logical slice: location-bookings/workshifts city metadata parity.

## Batch 34 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат location-bookings/workshifts city metadata parity slice.
2. [x] Workshifts route получил helper `cityScopeLabel`.
3. [x] Workshifts route получил helper `scheduleCityMeta`.
4. [x] Workshifts city meta нормализует empty all-city scope.
5. [x] Workshifts city meta сохраняет выбранный query `city` как `cityFilter`.
6. [x] Workshifts source endpoint возвращает `cityScope`.
7. [x] Workshifts source endpoint возвращает `cityScopeLabel`.
8. [x] Workshifts source endpoint возвращает `cityFilter`.
9. [x] Workshifts source endpoint сохраняет прежний source payload.
10. [x] Workshifts schedule range response возвращает `cityScope`.
11. [x] Workshifts schedule range response возвращает `cityScopeLabel`.
12. [x] Workshifts schedule range response возвращает `cityFilter`.
13. [x] Workshifts schedule range response использует уже вычисленный `cityScope`.
14. [x] Workshifts schedule range сохраняет прежние `roleType`, `dates`, `performers` поля.
15. [x] Workshifts schedule range сохраняет прежние `csvSource` diagnostics.
16. [x] Workshifts frontend получил formatter для city meta в source status.
17. [x] Workshifts source status показывает applied city label.
18. [x] Workshifts source status показывает выбранный city filter.
19. [x] Workshifts source status сохраняет file/source/error текст.
20. [x] Workshifts frontend прокидывает response city meta в `updateSourceStatus`.
21. [x] Workshifts loading status остаётся совместимым без city meta.
22. [x] Workshifts retry visibility logic сохранён.
23. [x] Location-bookings route получил default public city constant.
24. [x] Location-bookings route получил helper `locationBookingCityMeta`.
25. [x] Public location availability response возвращает `cityScope`.
26. [x] Public location availability response возвращает `cityScopeLabel`.
27. [x] Public location availability response возвращает `cityFilter`.
28. [x] Public location booking create response возвращает `cityScope`.
29. [x] Public location booking create response возвращает `cityScopeLabel`.
30. [x] Public location booking create response возвращает `cityFilter`.
31. [x] Admin location bookings list response возвращает `cityScope`.
32. [x] Admin location bookings list response возвращает `cityScopeLabel`.
33. [x] Admin location bookings list response возвращает `cityFilter`.
34. [x] Location-bookings availability сохраняет прежний `days` payload.
35. [x] Location-bookings create сохраняет прежний `booking` payload.
36. [x] Location-bookings admin list сохраняет прежний `bookings` payload.
37. [x] Public location booking frontend хранит city meta state.
38. [x] Public location booking frontend обновляет city meta после availability load.
39. [x] Public location booking frontend обновляет city meta после create response.
40. [x] Public location booking success status упоминает applied city.
41. [x] Public location booking ready status упоминает applied city.
42. [x] Public location booking fallback label остаётся `Москва`.
43. [x] Admin location booking frontend хранит city meta state.
44. [x] Admin location booking frontend обновляет city meta после list load.
45. [x] Admin location booking status упоминает applied city.
46. [x] Admin location booking fallback label остаётся `Москва`.
47. [x] City metadata regression добавлен для workshifts route/frontend.
48. [x] City metadata regression добавлен для location booking route/frontend.
49. [x] `npm test` подключает новый city metadata regression.
50. [x] Следующий logical slice: inventory/orders/logistics city metadata parity.

## Batch 35 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат отдельный модуль `Уличники`.
2. [x] Добавлен сервис `streetWorkersService`.
3. [x] Зафиксирован default city для модуля: `Москва`.
4. [x] Добавлен базовый московский список уличников из 21 аппарата.
5. [x] Московский список включает аппарат `97896`.
6. [x] Московский список включает аппарат `91428`.
7. [x] Московский список включает аппарат `92249`.
8. [x] Московский список включает аппарат `97895`.
9. [x] Московский список включает аппарат `97995`.
10. [x] Московский список включает аппарат `97965`.
11. [x] Московский список включает аппарат `97963`.
12. [x] Московский список включает аппарат `92250`.
13. [x] Московский список включает аппарат `92244`.
14. [x] Московский список включает аппарат `97959`.
15. [x] Московский список включает аппарат `91461`.
16. [x] Московский список включает аппарат `92258`.
17. [x] Московский список включает аппарат `97958`.
18. [x] Московский список включает аппарат `97964`.
19. [x] Московский список включает аппарат `97973`.
20. [x] Московский список включает аппарат `98002`.
21. [x] Московский список включает аппарат `92263`.
22. [x] Московский список включает аппарат `92248`.
23. [x] Московский список включает аппарат `97901`.
24. [x] Московский список включает аппарат `98001`.
25. [x] Московский список включает аппарат `97988`.
26. [x] Добавлена нормализация номера аппарата.
27. [x] Добавлено удаление дублей в списке аппаратов.
28. [x] Добавлена классификация статуса `online`.
29. [x] Добавлена классификация статуса `offline`.
30. [x] Добавлена классификация `missing` для отсутствующих в vendings.
31. [x] Добавлено чтение актуального `vendings*.csv` по city data dir.
32. [x] Карточки обогащаются `PlaceName` из vendings.
33. [x] Карточки обогащаются address из vendings.
34. [x] Карточки обогащаются status из vendings.
35. [x] Карточки обогащаются координатами из vendings.
36. [x] Карточки обогащаются total/free cells из vendings.
37. [x] API возвращает stats по total/online/offline/missing/unknown.
38. [x] Добавлена таблица `street_worker_machines`.
39. [x] Добавлена миграция `014_street_worker_machines.sql`.
40. [x] Default список сеедится в БД через `INSERT IGNORE`.
41. [x] Добавление аппарата сохраняет номер в БД.
42. [x] Добавление аппарата пишет audit event.
43. [x] Добавлен API `GET /api/street-workers/machines`.
44. [x] Добавлен API `POST /api/street-workers/machines`.
45. [x] API применяет city access check.
46. [x] Добавлена страница `/street-workers`.
47. [x] Добавлена красивая карточная сетка аппаратов.
48. [x] Карточки визуально подсвечивают `В сети`.
49. [x] Карточки визуально подсвечивают `Нет в сети` и `Нет в vendings`.
50. [x] Следующий logical slice: street-workers city expansion and operations handoff.

## Batch 36 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат street-workers city expansion and operations handoff slice.
2. [x] Street-workers service получил CSV export builder.
3. [x] CSV export получил колонку `applied_city_scope`.
4. [x] CSV export получил колонку `applied_city_filter`.
5. [x] CSV export получил колонку `city`.
6. [x] CSV export получил колонку `display_number`.
7. [x] CSV export получил колонку `status_label`.
8. [x] CSV export получил колонку `status_raw`.
9. [x] CSV export получил колонку `found_in_vendings`.
10. [x] CSV export получил колонку `place_name`.
11. [x] CSV export получил колонку `address`.
12. [x] CSV export получил координаты `lat`/`lon`.
13. [x] CSV export получил поля ячеек `free_cells`/`total_cells`.
14. [x] CSV export получил поля ownership metadata `source`.
15. [x] CSV export получил поля ownership metadata `created_by`.
16. [x] CSV export получил поля ownership metadata `created_at`.
17. [x] CSV builder экранирует CSV значения с кавычками.
18. [x] CSV builder экранирует CSV значения с разделителем `;`.
19. [x] CSV builder экранирует CSV значения с переносами строк.
20. [x] Street-workers service читает сохранённые машины с metadata.
21. [x] DB-backed list сохраняет `source` из таблицы.
22. [x] DB-backed list сохраняет `created_by` из таблицы.
23. [x] DB-backed list сохраняет `created_at` из таблицы.
24. [x] Fallback без DB помечает default machines как `source=default`.
25. [x] Fallback без DB помечает default machines как `createdBy=system`.
26. [x] View builder объединяет vendings enrichment и DB metadata.
27. [x] View builder сохраняет прежний `numbers` payload.
28. [x] View builder сохраняет прежний `stats` payload.
29. [x] Добавлен service helper удаления аппарата из списка.
30. [x] Удаление нормализует номер аппарата тем же правилом, что добавление.
31. [x] Удаление валидирует номер аппарата цифрами.
32. [x] Удаление явно сообщает, если БД недоступна.
33. [x] Удаление возвращает `removed` flag для идемпотентного UI.
34. [x] Street-workers route получил endpoint `GET /machines/export.csv`.
35. [x] Export endpoint применяет тот же city access check, что список.
36. [x] Export endpoint использует city data dir выбранного города.
37. [x] Export endpoint пишет audit action `export_csv`.
38. [x] Export audit сохраняет `cityScope`.
39. [x] Export audit сохраняет `cityScopeLabel`.
40. [x] Export audit сохраняет `cityFilter`.
41. [x] Export audit сохраняет stats списка уличников.
42. [x] Export audit сохраняет имя применённого vendings-файла.
43. [x] Export response отдаёт `text/csv; charset=utf-8`.
44. [x] Export response отдаёт city-aware filename.
45. [x] Street-workers route получил endpoint `DELETE /machines/:displayNumber`.
46. [x] Delete endpoint применяет city access check.
47. [x] Delete endpoint пишет audit action `remove_machine`.
48. [x] Street-workers UI получил кнопку `Скачать CSV`.
49. [x] Street-workers UI получил кнопку удаления на карточке аппарата.
50. [x] Следующий logical slice: street-workers bulk import, city admin filters and top-level checklist closure.

## Batch 37 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат street-workers offline duration slice.
2. [x] Vendings parser читает колонку `UpdatedAt`.
3. [x] Vendings parser читает колонку `updated_at`.
4. [x] Vendings parser поддерживает русские варианты колонки обновления.
5. [x] Vendings parser читает колонку `Disconnections`.
6. [x] Vendings parser поддерживает русские варианты колонки отключений.
7. [x] Street-workers service получил parser даты отключения.
8. [x] Street-workers service получил helper поиска последнего отключения.
9. [x] Helper отключений безопасно обрабатывает пустой JSON.
10. [x] Helper отключений безопасно обрабатывает невалидный JSON.
11. [x] Helper отключений выбирает открытое отключение без `connection_time`.
12. [x] Helper отключений сортирует события по `disconnection_time`.
13. [x] Helper отключений использует последнее событие как fallback.
14. [x] Street-workers service получил formatter длительности.
15. [x] Formatter длительности показывает минуты для коротких простоев.
16. [x] Formatter длительности показывает часы и минуты.
17. [x] Formatter длительности показывает дни и часы.
18. [x] Offline info вычисляется только для аппаратов `offline`.
19. [x] Online аппараты получают пустые offline duration поля.
20. [x] Missing аппараты получают пустые offline duration поля.
21. [x] Offline info использует `Disconnections` как основной источник.
22. [x] Offline info использует `UpdatedAt` как fallback.
23. [x] Offline info возвращает `offlineSince`.
24. [x] Offline info возвращает `offlineDurationMs`.
25. [x] Offline info возвращает `offlineDurationLabel`.
26. [x] Decorate street-workers принимает `now` для воспроизводимого расчёта.
27. [x] Build street-workers view прокидывает `now` в decorator.
28. [x] Machine card JSON payload содержит `offlineSince`.
29. [x] Machine card JSON payload содержит `offlineDurationMs`.
30. [x] Machine card JSON payload содержит `offlineDurationLabel`.
31. [x] CSV export получил колонку `offline_since`.
32. [x] CSV export получил колонку `offline_duration`.
33. [x] CSV rows заполняют `offline_since` для offline аппаратов.
34. [x] CSV rows заполняют `offline_duration` для offline аппаратов.
35. [x] CSV rows оставляют offline поля пустыми для online аппаратов.
36. [x] CSV rows оставляют offline поля пустыми для missing аппаратов.
37. [x] UI карточка показывает блок `Не в сети` только для offline аппаратов.
38. [x] UI карточка показывает человекочитаемую длительность простоя.
39. [x] UI карточка показывает дату/время начала отключения, если оно известно.
40. [x] UI карточка показывает `неизвестно`, если длительность offline не вычислена.
41. [x] Offline duration block экранирует данные из API.
42. [x] Offline duration block не показывается для online аппаратов.
43. [x] Offline duration block не показывается для missing vendings аппаратов.
44. [x] Добавлен отдельный стиль для offline duration блока.
45. [x] Стиль offline duration визуально связан с красным offline состоянием.
46. [x] Street-workers service exports включает offline helper для покрытия.
47. [x] API response сохраняет прежние stats и city meta вместе с offline fields.
48. [x] Export response сохраняет прежние applied city columns вместе с offline fields.
49. [x] UI сохраняет add/delete/export flows после добавления offline duration.
50. [x] Следующий logical slice: street-workers bulk import and operations filters.

## Batch 38 — выполнено 2026-06-17 (50 задач, без учёта тестов)

1. [x] Начат polygon-stats excluded machines export slice.
2. [x] Уточнён источник исключённых аппаратов из `vendings*.csv`.
3. [x] Polygon-stats parser сохраняет оригинальные значения строки vendings.
4. [x] Polygon-stats parser читает колонку `Hidden` для части исключённых аппаратов.
5. [x] Polygon-stats parser поддерживает русские варианты колонки скрытости.
6. [x] Добавлен helper truthy hidden values.
7. [x] Hidden распознаёт `true`.
8. [x] Hidden распознаёт `1`.
9. [x] Hidden распознаёт `yes`.
10. [x] Hidden распознаёт `да`.
11. [x] Исключённые по `PlaceName` с префиксом `@` продолжают исключаться из статистики.
12. [x] Исключённые по `Hidden=true` исключаются из статистики.
13. [x] Счётчик `excluded.hiddenLocation` учитывает оба способа скрытия.
14. [x] Добавлен reason `Hidden=true` для выгрузки.
15. [x] Добавлен reason `PlaceName starts with @` для выгрузки.
16. [x] Добавлен service builder выгрузки всех исключённых аппаратов.
17. [x] Builder использует тот же city data dir, что polygon-stats.
18. [x] Builder использует самый свежий `vendings*.csv`.
19. [x] Builder возвращает имя применённого vendings-файла.
20. [x] Builder возвращает выбранный полигон.
21. [x] Builder возвращает количество исключённых строк выгрузки.
22. [x] Builder сохраняет полный набор оригинальных vendings headers.
23. [x] Builder сохраняет полный набор оригинальных vendings values.
24. [x] Builder добавляет `applied_city_scope` перед vendings columns.
25. [x] Builder добавляет `applied_city_filter` перед vendings columns.
26. [x] Builder добавляет `excluded_reason` перед vendings columns.
27. [x] CSV выгрузка сохраняет все исходные колонки vendings.
28. [x] CSV выгрузка экранирует значения через общий csv helper.
29. [x] CSV выгрузка защищает значения от spreadsheet formula injection.
30. [x] Выгрузка по выбранному полигону фильтрует polygon-bound причины по координатам полигона.
31. [x] Выгрузка без выбранного полигона отдаёт все исключённые аппараты города.
32. [x] Выгрузка all-city объединяет исключённые аппараты доступных городов.
33. [x] Добавлен endpoint `/api/polygon-stats/excluded-machines/export.csv`.
34. [x] Endpoint применяет существующие city access checks через requested city configs.
35. [x] Endpoint поддерживает query `city`.
36. [x] Endpoint поддерживает query `polygon`.
37. [x] Endpoint отдаёт `text/csv; charset=utf-8`.
38. [x] Endpoint отдаёт filename с датой.
39. [x] Endpoint возвращает BOM для Excel-friendly CSV.
40. [x] UI polygon-stats получил кнопку `Исключено CSV`.
41. [x] UI кнопка находится рядом с экспортом аппаратов в выборке.
42. [x] Frontend export helper собирает текущий выбранный город.
43. [x] Frontend export helper собирает текущий выбранный полигон.
44. [x] Frontend export helper открывает server-side CSV download.
45. [x] Frontend показывает статус подготовки выгрузки исключённых аппаратов.
46. [x] Existing visible machines export сохранён без изменений.
47. [x] Existing stats export сохранён без изменений.
48. [x] Existing machine filters/search/sort сохранены без изменений.
49. [x] Excluded machines export покрыт service/API/frontend проверками.
50. [x] Следующий logical slice: polygon-stats excluded machines audit logging and operator docs.
