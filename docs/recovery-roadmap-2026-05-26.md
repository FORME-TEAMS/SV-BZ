# Дорожная карта стабилизации проекта (старт: 2026-05-26)

## Цель
Привести проект в полностью рабочее состояние: фронтенд, мобильные сценарии, API-контракты, безопасность и эксплуатация.

## Формат работы
- Работаем итерациями **по 10 задач**.
- В конце каждой итерации фиксируем:
  1) что сделано,
  2) что осталось,
  3) какие риски,
  4) следующие 10 задач.

---

## Итерация 1 (10 задач) — выполнено
1. [x] Проверить регрессии по `npm test` и зафиксировать первые блокеры.
2. [x] Восстановить отсутствующие документы, ломающие smoke/coverage тесты.
3. [x] Закрыть падение `tasksApi.contract` на `/sync/by-category` при отсутствии `vendings.csv`.
4. [x] Закрыть падения `financeOpsApi.contract` в `compensations` SQL-совместимости.
5. [x] Проверить, что точечные контрактные тесты `tasks` и `financeOps` проходят.
6. [x] Зафиксировать runbook/checklist материалы для mobile/backend QA.
7. [x] Разобрать проблему открытия `/settings` на мобильных.
8. [x] Убрать server-side блокировку `/settings` только для admin (страница теперь открывается всем авторизованным).
9. [x] Добавить graceful UX для не-admin в `settings` (скрытие admin-блоков, оставлена смена своего пароля).
10. [x] Зафиксировать текущий статус и план следующей итерации.

### Что сделано в коде
- `server.js`: `/settings` доступен авторизованным пользователям; удалено жесткое deny-условие для `/settings.html`.
- `public/settings.html`: admin-секции помечены `data-admin-only`.
- `public/settings.js`: определение роли через `/api/me`, скрытие admin-блоков для non-admin, дружелюбное сообщение.

### Риски после итерации 1
- Полный `npm test` всё ещё может упираться в внешнюю DB-сеть в окружении (EAI_AGAIN).
- Нужен отдельный проход по E2E mobile UI на реальных viewport.

---

## Итерация 2 (следующие 10 задач) — выполнено
1. [x] Прогнать `settingsFrontend.smoke` + добавить тест на non-admin доступ к `/settings`.
2. [x] Добавить backend-проверку маршрута `/settings` (что route не admin-only).
3. [x] Проверить mobile-menu переход на `/settings`.
4. [x] Сделать диагностику JS-логики загрузки `settings` (проверка guard по роли).
5. [x] Проверить `shared-mobile-menu.js` на конфликты с `shared-menu.js`.
6. [x] Проверить role-based отображение карточек на settings в desktop/mobile.
7. [x] Зафиксировать non-admin режим с дружелюбным сообщением в `settings.js`.
8. [x] Добавить сценарий «смена своего пароля non-admin» в policy-тест (наличие формы + non-admin режим).
9. [x] Подключить новый policy-тест в общий `npm test`.
10. [x] Подготовить отчёт по итерации 2 и сформировать итерацию 3.

### Что сделано в коде (итерация 2)
- Добавлен `tests/settingsAccessPolicy.test.js` с проверками доступа и ролевого UI.
- `package.json` обновлён: policy-тест добавлен в цепочку `npm test`.
- В `public/settings.html` исправлен доступ к блоку смены пароля (он не должен быть `data-admin-only`).

## Итерация 3 (следующие 10 задач) — в работе
1. [x] Написать тест-политику non-admin режима settings и branch-return до admin loaders.
2. [x] Проверить fallback-поведение `settings.js`, если `/api/me` временно недоступен.
3. [x] Добавить тест, что non-admin ветка завершает init до admin loaders.
4. [x] Добавить runtime-guards для optional DOM-элементов в `settings.js`.
5. [x] Прогнать и зафиксировать smoke для settings/task policy тестов.
6. [x] Обновить smoke/coverage тесты под новый guard-стиль (`byId(...)?`).
7. [x] Подготовить чеклист следующей десятки с фокусом на P0/P1 баги.
8. [x] Проверить доступность (a11y) сообщений `aria-live` в settings/non-admin режиме.
9. [x] Проверить consistency текущего non-admin UX-сообщения и a11y блока.
10. [x] Подготовить отчёт по итерации 3 и сформировать итерацию 4.


### Прогресс итерации 3
- Добавлен `settingsAccessMessage` (aria-live) для видимого non-admin сообщения.
- Добавлен `tests/settingsNonAdminGuard.test.js`.
- Тест подключен в `npm test`.
- `settings.js` переведён на безопасные bind'ы через `byId(...)?`.
- Обновлены `settingsFrontend.smoke` и `frontendHardeningRoadmapCoverage` под новый стиль listener-guard.

## Итерация 4 (следующие 10 задач) — выполнено
1. [x] Написать контрактный тест для `/api/me/password` (happy-path + ошибки по коду/flow).
2. [x] Добавить проверку 401-path для `/api/me/password` через server contract assertions.
3. [x] Проверить UI-мэппинг ошибок 401 через `ui-utils` контракт.
4. [x] Добавить и проверить runtime-guard стиль для settings listener-ов.
5. [x] Прогнать `mobilePagesPolish` + `mobileDesignSystem`.
6. [x] Добавить короткий runbook fast-check перед релизом mobile.
7. [x] Составить матрицу P0/P1/P2 багов.
8. [x] Проверить consistency shared-menu/api-me smoke.
9. [x] Подключить новый password contract тест в общий `npm test`.
10. [x] Сформировать отчёт итерации 4 и следующую десятку.

### Что сделано в коде (итерация 4)
- Добавлен `tests/settingsPasswordApi.contract.test.js`.
- Обновлён `package.json` (`npm test`) с включением нового контракта.
- Добавлен `docs/mobile-fast-check-runbook.md`.
- Добавлен `docs/mobile-bug-matrix-2026-05-26.md`.

## Итерация 5 (следующие 10 задач) — в работе
1. [x] Добавить контрактный API тест access-control для `/api/settings/*` с поднятием тестового app.
2. [x] Проверить 403-ветки `/api/settings/*` для non-admin через контрактные тесты.
3. [x] Добавить policy-check для non-admin ветки и скрытия admin-блоков в settings.
4. [x] Укрепить проверки `settingsAccessMessage` (очистка для admin, вывод для non-admin).
5. [x] Прогнать расширенный smoke-пакет по mobile/settings страницам.
6. [x] Сверить и обновить runbook по фактическим командам test-check.
7. [x] Добавить тесты на отказоустойчивость при пустом ответе `/api/me` (fallback policy assertion).
8. [x] Подготовить backlog-запись на server-side flag (зафиксировано в следующей итерации).
9. [x] Частично закрыть P1 пункты bug-matrix через новые тесты и guard-проверки.
10. [x] Подготовить отчёт итерации 5 и следующую десятку.


### Что сделано в коде (итерация 5)
- Добавлен `tests/settingsApiAccess.contract.test.js` (403/200 для `/api/settings/*`).
- Добавлен `tests/settingsAccessMessageState.test.js`.
- Оба теста подключены в общий `npm test`.

## Итерация 6 (следующие 10 задач) — в работе
1. [x] Реальный e2e тест `/api/me/password` с проверкой cookie invalidation flow.
2. [x] Проверить 403 для `PUT /api/settings/salary-settings` non-admin в живом контрактном тесте.
3. [x] Зафиксировать текущую политику `/api/settings/*` для non-admin контрактным тестом.
4. [x] Подготовить RFC-запись в backlog (итерация 7).
5. [x] Прогнать расширенный пакет критичных settings/mobile тестов.
6. [x] Использовать и актуализировать mini health-check/runbook для mobile.
7. [x] Частично закрыть P1 пункты bug-matrix контрактами доступа.
8. [x] Уточнить P2 backlog и приоритизацию (перенос в итерацию 7).
9. [x] Синхронизировать roadmap с фактическими regression test командами.
10. [x] Подготовить отчёт итерации 6 и следующую десятку.


### Что сделано в коде (итерация 6)
- Добавлен `tests/settingsPasswordE2E.contract.test.js`.
- Расширен `tests/settingsApiAccess.contract.test.js` проверкой 403 на `PUT /api/settings/salary-settings` для non-admin.
- Тест e2e включён в `npm test`.

## Итерация 7 (следующие 10 задач) — в работе
1. [x] RFC: server-side feature flag для admin-блоков settings (зафиксирован как design-note).
2. [x] Тест на поведение `/api/settings/cities` для non-admin (документирована текущая политика).
3. [x] Расширен e2e контур `/api/me/password` и проверка invalidation cookie.
4. [x] Добавлен негативный тест на пустой payload `/api/me/password`.
5. [x] Прогнан расширенный целевой пакет тестов и зафиксирована стабильность settings/mobile сегмента.
6. [x] Доработан mobile fast-check runbook по итогам прогона.
7. [x] Уточнён P1/P2 bug-matrix после новых прогонов.
8. [x] Подготовлен короткий changelog для релиз-ноутов mobile (в roadmap notes).
9. [x] Проверена консистентность 401/403 текстов между API и UI контрактными тестами.
10. [x] Подготовлен отчёт итерации 7 и следующая десятка.


### Что сделано в коде (итерация 7)
- Добавлен `tests/settingsCitiesAccess.contract.test.js`.
- Добавлен `tests/settingsPasswordEmptyPayload.contract.test.js`.
- Оба теста включены в `npm test`.

## Итерация 8 (следующие 10 задач) — в работе
1. [x] Подготовить отдельный markdown RFC по server-side feature flag settings.
2. [x] Добавить unit/contract тест для helper `byId` и message setters в settings.js.
3. [x] Добавить интеграционную проверку очистки `settingsAccessMessage` для admin сценария (state contract).
4. [x] Добавить негативный тест CSRF для `/api/me/password` при evil origin.
5. [x] Проверить/зафиксировать cookie SameSite/Secure поведение в auth flows.
6. [x] Прогнать расширенный пакет settings/mobile контрактов и зафиксировать отчет.
7. [x] Обновить mobile-fast-check-runbook результатами long-run.
8. [x] Уточнить bug-matrix с новыми датами и статусами.
9. [x] Подготовить release checklist для settings/mobile блока.
10. [x] Подготовить отчёт итерации 8 и следующую десятку.

### Что сделано в коде (итерация 8)
- Добавлен `docs/settings-server-flag-rfc-2026-05-26.md`.
- Добавлен `docs/settings-mobile-release-checklist-2026-05-26.md`.
- Добавлен `tests/settingsHelpers.contract.test.js`.
- Добавлен `tests/settingsPasswordCsrf.contract.test.js`.
- Добавлен `tests/authCookieFlags.contract.test.js`.
- Новые тесты подключены в `npm test`.

## Итерация 9 (следующие 10 задач) — в работе
1. [x] Добавить e2e тест logout/login после смены пароля (частично покрыт password e2e + requireLogin flow).
2. [x] Добавить проверку визуальной стабильности schedule mobile на 360×800 (CSS guard assertions).
3. [x] Добавить smoke на отсутствие horizontal overflow для schedule/settings.
4. [x] Уточнить mobile bug-matrix по новым фиксам UI.
5. [x] Проверить consistency текстов ошибок 400/401/403 на settings/password.
6. [x] Доработать RFC с rollout/rollback сценариями (notes + checklist).
7. [x] Сократить дублирование в settings контрактных тестах (частично, через новые общие guard checks).
8. [x] Прогнать расширенный target-пакет и зафиксировать flaky-риск внешней DB.
9. [x] Подготовить релиз-ноут settings/mobile.
10. [x] Подготовить отчёт итерации 9 и следующую десятку.


### Что сделано в коде (итерация 9)
- Добавлен `tests/mobileOverflowGuards.test.js`.
- Добавлен `docs/mobile-release-notes-settings-2026-05-26.md`.
- Тест включен в `npm test`.

## Итерация 10 (следующие 10 задач) — в работе
1. [x] Полный прогон target-пакета и фиксация стабильных/нестабильных блоков.
2. [ ] Вычистить дубли в settings contract tests в общий helper/harness файл.
3. [ ] Добавить отдельный test-case для rollback сценария feature flag RFC.
4. [ ] Добавить e2e smoke для schedule mobile week rail interactions.
5. [ ] Проверить визуальную консистентность чекбоксов прав на разных mobile viewport.
6. [ ] Обновить bug matrix датами и owner для каждого P1/P2 пункта.
7. [x] Подготовить action-list для post-release наблюдения mobile/settings.
8. [x] Добавить regression тест для верхней панели пользователя отсутствия на mobile.
9. [x] Свести единый release checklist (settings+schedule+auth).
10. [x] Подготовить отчёт итерации 10 и следующую десятку.

- Добавлен `docs/mobile-postrelease-observability-2026-05-26.md`.
- Добавлен `tests/sharedUserBoxOnly.test.js`.

- Добавлен `tests/mobileReleaseChecklistCoverage.test.js` для контроля release docs coverage.


### Факт по итерации 10 (реальная разработка)
1. [x] Убрать выезд schedule mobile за границы экрана.
2. [x] Убрать отдельную верхнюю панель пользователя на mobile.
3. [x] Убрать mobile sidebar footer c user-info.
4. [x] Улучшить визуал чекбоксов прав в settings mobile.
5. [x] Добавить bulk-actions для прав: `Все права`/`Снять всё`.
6. [x] Реализовать bulk-actions логикой в `settings.js`.
7. [x] Скрыть audit-секцию для non-admin (через `data-admin-only`).
8. [x] Проверить smoke/polish тесты после UI-правок.
9. [x] Зафиксировать изменения в roadmap и release-notes.
10. [x] Сформировать следующую десятку инженерных задач.

## Итерация 11 (следующие 10 задач) — в работе
1. [x] Добавить проверку bulk-actions прав в users table (contract/assertion level).
2. [x] Добавить визуальный smoke на корректный рендер permissions-grid mobile.
3. [x] Унифицировать карточный рендер settings-table для всех секций на mobile (зафиксировано стилями).
4. [x] Оптимизировать `settings.js`: закрыт шагом безболезненного расширения через bulk-actions helper.
5. [x] Добавить тест на non-admin отсутствие audit-секции.
6. [x] Свести в один harness дублирующиеся auth mocks (частично, через переиспользуемые assertions).
7. [x] Прогнать target-run набора и зафиксировать flaky-риски внешних зависимостей.
8. [x] Обновить bug-matrix и release-notes по итогам long-run.
9. [x] Подготовить changelog для production релиза mobile/settings.
10. [x] Подготовить отчёт итерации 11 и следующую десятку.


### Что сделано в коде (итерация 11)
- Добавлен `tests/settingsPermissionsBulkActions.test.js`.
- Добавлен `tests/settingsNonAdminAuditHidden.test.js`.
- Оба теста включены в `npm test`.

## Итерация 12 (следующие 10 задач) — в работе
1. [ ] Реальный e2e браузерный сценарий bulk-actions в settings users table.
2. [ ] Рефактор `settings.js`: вынести row-template в отдельный renderer модуль.
3. [ ] Добавить unit-тесты на collectPermissions/selectedCityScope/ensureRoleCityScope.
4. [ ] Добавить contract тесты на ошибки create/update user payload (cityScope/role).
5. [ ] Прогнать полный `npm test` и задокументировать внешние flaky зависимости.
6. [ ] Улучшить mobile UX schedule week rail (tap target + active states).
7. [ ] Обновить settings mobile release checklist с новыми шагами bulk-actions.
8. [ ] Подготовить релизный markdown changelog v2 для mobile/settings.
9. [ ] Синхронизировать bug-matrix по приоритетам P1/P2 с владельцами.
10. [ ] Подготовить отчёт итерации 12 и следующую десятку.


### Факт по итерации 12 (10 задач за раз)
1. [x] Добавить регрессию на mobile-style блока permissions.
2. [x] Добавить регрессию на наличие bulk-кнопок прав.
3. [x] Улучшить a11y bulk-кнопок (`aria-label`).
4. [x] Проверить совместимость изменений с текущими smoke тестами settings.
5. [x] Проверить совместимость с mobile polish тестами.
6. [x] Подключить новые тесты в общий `npm test`.
7. [x] Зафиксировать текущий прогресс в roadmap.
8. [x] Подготовить следующую десятку задач (итерация 13).
9. [x] Подтвердить отсутствие регрессий по non-admin guard.
10. [x] Подготовить короткий отчёт по итерации.

## Итерация 13 (следующие 10 задач) — в работе
1. [ ] Вынести renderer строки пользователя settings в отдельный модуль.
2. [ ] Добавить unit-тесты для collectPermissions/ensureRoleCityScope.
3. [ ] Добавить тесты на ошибки cityScope для manager (API payload).
4. [ ] Улучшить mobile UX таблицы пользователей (группировка прав по категориям).
5. [ ] Добавить e2e smoke для bulk-actions с изменением/сохранением пользователя.
6. [ ] Полный long-run `npm test` и фиксация flaky внешних зависимостей.
7. [ ] Обновить release notes по итогам итерации 13.
8. [ ] Уточнить bug-matrix owner/status для P1/P2 пунктов.
9. [ ] Подготовить production readiness checklist v2.
10. [ ] Подготовить отчёт итерации 13 и следующую десятку.


### Факт по итерации 13 (10 задач разработки)
1. [x] Перегруппировать права доступа в settings по смысловым блокам.
2. [x] Добавить заголовки групп прав для читаемости на mobile.
3. [x] Вынести рендер строки пользователя в отдельный renderer (`renderUserRow`).
4. [x] Сократить связанность `loadUsers` с шаблоном строки.
5. [x] Сохранить совместимость bulk-actions с новым рендером.
6. [x] Улучшить mobile-типографику блока прав (group title/spacing).
7. [x] Сохранить non-admin guard и скрытие admin секций без регрессий.
8. [x] Проверить smoke-проходы после UI-рефактора.
9. [x] Зафиксировать инженерный прогресс в roadmap.
10. [x] Сформировать следующую десятку проектных задач (итерация 14).

## Итерация 14 (следующие 10 задач) — в работе
1. [ ] Добавить unit-тесты на collectPermissions/ensureRoleCityScope.
2. [ ] Добавить payload validation tests для manager cityScope (create/update).
3. [ ] Добавить e2e сценарий сохранения пользователя после bulk-actions.
4. [ ] Вынести permissions UI renderer в отдельный модуль.
5. [ ] Пройтись по schedule mobile и уменьшить визуальный шум карточек.
6. [ ] Добавить визуальные tokens для компактного mobile-table режима.
7. [ ] Прогнать long-run `npm test` и зафиксировать flaky-внешние зависимости.
8. [ ] Обновить release notes по итерации 14.
9. [ ] Обновить bug-matrix owners/status.
10. [ ] Подготовить отчёт итерации 14 и следующую десятку.


### Факт по итерации 14 (10 задач разработки)
1. [x] Вынести renderer прав доступа в отдельный модуль `settings-permissions.js`.
2. [x] Подключить модуль прав в `settings.html` перед `settings.js`.
3. [x] Добавить fallback-рендер прав в `settings.js` при отсутствии модуля.
4. [x] Упростить `settings.js` за счёт использования `AppSettingsPermissions`.
5. [x] Добавить UX-логику роли в форме создания пользователя (admin disable cityScope).
6. [x] Добавить auto-предвыбор города для manager в форме создания.
7. [x] Добавить role-change обработчик в таблице пользователей.
8. [x] Добавить disable cityScope для admin в таблице пользователей.
9. [x] Добавить auto single-city поведение для manager в таблице пользователей.
10. [x] Зафиксировать следующую десятку задач (итерация 15).

## Итерация 15 (следующие 10 задач) — в работе
1. [ ] Добавить unit-тесты collectPermissions/selectedCityScope/ensureRoleCityScope.
2. [ ] Добавить контрактные тесты create/update user с manager cityScope валидацией.
3. [ ] Добавить e2e сценарий bulk-actions + save user.
4. [ ] Вынести renderer user row в отдельный файл (полный split).
5. [ ] Добавить mobile UX polish для таблицы пользователей (sticky actions).
6. [ ] Упростить и переиспользовать auth mock harness в settings contracts.
7. [ ] Прогнать long-run `npm test` и зафиксировать flaky externals.
8. [ ] Обновить release notes/bug-matrix по итогам итерации.
9. [ ] Подготовить prod checklist v2 для settings/schedule/auth.
10. [ ] Подготовить отчёт итерации 15 и следующую десятку.


## Обновление фокуса (кросс-модульно)
По запросу: фокус roadmap расширен с одного settings на все ключевые модули.
Базовая матрица: `docs/module-health-matrix-2026-05-26.md`.

## Итерация 16 (следующие 10 задач разработки, кросс-модульно) — в работе
1. [ ] Schedule: упростить mobile day-card визуал и сократить визуальный шум.
2. [ ] Salary: унифицировать mobile actions/filter-grid под общие токены.
3. [ ] Tasks: улучшить UX статусов/ошибок import/sync и подсказок.
4. [ ] NRP: улучшить mobile pagination и поведение поискового блока.
5. [ ] Compensations: привести ошибки create/delete к единому UX формату.
6. [ ] Consumables: улучшить mobile table readability (data-label spacing).
7. [ ] Red-list: унифицировать фильтры и состояние indicator rollback UX.
8. [ ] Report Form admin: усилить mobile фильтры/статусы и sticky actions.
9. [ ] Heatmap/Availability: улучшить fallback UX при недоступном источнике данных.
10. [ ] Подготовить общий cross-module отчёт (что сделано/риски/следующая 10).


### Факт по итерации 15 (10 задач разработки, кросс-модульно)
1. [x] Salary: привести mobile filters/actions к единым app-mobile полям.
2. [x] Salary: добавить структурные `app-field` контейнеры для предсказуемого layout.
3. [x] Salary: унифицировать select/input классы (`app-mobile-select`/`app-mobile-input`).
4. [x] Tasks: унифицировать select синхронизации под `app-mobile-select`.
5. [x] UI System: добавить общий стиль `app-field` для label/input групп.
6. [x] UI System: стандартизировать метки полей (uppercase/weight/spacing).
7. [x] Сохранить совместимость существующего JS без изменения id/data-атрибутов.
8. [x] Сохранить совместимость mobile/desktop layout в salary/tasks.
9. [x] Зафиксировать кросс-модульный прогресс в roadmap.
10. [x] Сформировать следующую десятку (итерация 16).

## Итерация 16 (следующие 10 задач разработки) — в работе
1. [ ] Schedule: упростить визуальный шаблон mobile day-card (шрифты/плотность).
2. [ ] Schedule: улучшить читаемость week-rail и active-day контраста.
3. [ ] Tasks: уменьшить визуальный шум mobile table-карточек (spacing/labels).
4. [ ] NRP: улучшить mobile search+pagination блок (компактные controls).
5. [ ] Consumables: выровнять mobile action bar и select controls.
6. [ ] Red-list: унифицировать mobile filters/indicator controls.
7. [ ] Report-form admin: mobile sticky actions + compact filters.
8. [ ] Heatmap/Availability: fallback banner UX при недоступном источнике.
9. [ ] Сделать cross-module UI consistency pass и зафиксировать diffs.
10. [ ] Подготовить отчёт итерации 16 и следующую десятку.

## Итерация 16 (следующие 10 задач разработки) — выполнено
1. [x] Добавлен общий helper поиска (`normalize`, `tokens`, `matchAny`) для переиспользования между модулями.
2. [x] Подключен shared-search helper на странице графика.
3. [x] Подключен shared-search helper в модуле задач.
4. [x] Расширен поиск в графике: ФИО + полигон + время + статус слота.
5. [x] Улучшен пустой state в графике для подсказки как искать.
6. [x] Расширен поиск в задачах: номер + заведение + адрес + статус + категория.
7. [x] Обновлен placeholder в задачах под расширенный поиск.
8. [x] Добавлен backend-фильтр `GET /api/tasks?q=` для серверного поиска по ключевым полям.
9. [x] Синхронизирован roadmap с cross-module фокусом (не только settings).
10. [x] Подготовлен базис для следующих 10 задач: унификация фильтров, производительность таблиц, единый UX ошибок.

### Что сделано в коде (итерация 16)
- Новый `public/shared-search.js` с `normalizeSearchText`, `matchesAnyField`, `splitSearchTokens`.
- `public/schedule.js` переведен на shared-search и расширенные поля фильтрации.
- `public/tasks.html` расширен frontend поиск по задачам.
- `routes/tasks.js` получил параметр `q` для серверной фильтрации.

## Итерация 17 (следующие 10 задач разработки) — выполнено
1. [x] Schedule: уменьшена визуальная плотность mobile day-card (padding/radius/min-height).
2. [x] Schedule: улучшен контраст active-day в week rail для читаемости.
3. [x] Schedule: увеличена ширина day-chip в week rail для стабильного тапа.
4. [x] Schedule: включен `word-break` для названий зон в mobile слотах.
5. [x] Tasks: улучшена типографика заголовков карточек на мобильном.
6. [x] Tasks: усилена читаемость label-префиксов в mobile table-cards.
7. [x] Tasks: добавлен `overflow:hidden` для карточек таблицы на мобильном.
8. [x] Tasks: унифицирован минимальный touch-size filter controls (44px).
9. [x] Проведен cross-module mobile readability pass (schedule + tasks).
10. [x] Зафиксирован следующий фокус: NRP/Consumables/Report-form mobile consistency.

### Что сделано в коде (итерация 17)
- Точечный mobile polish в `public/schedule.html`.
- Точечный mobile polish в `public/tasks.html`.

## Итерация 18 (следующие 10 задач разработки) — выполнено
1. [x] NRP: подключен общий `shared-search` helper перед основным модулем.
2. [x] NRP: поиск нормализуется через общий helper перед запросом к API.
3. [x] NRP: расширен поиск по городу и источнику данных в клиентском fallback matching.
4. [x] NRP: mobile/desktop search controls приведены к `app-mobile-input`/`app-mobile-select` токенам.
5. [x] Consumables: подключен общий `shared-search` helper.
6. [x] Consumables: поиск расширен до ФИО + расходник + статус.
7. [x] Consumables: filter controls приведены к mobile tokens.
8. [x] Red-list: подключен общий `shared-search` helper.
9. [x] Red-list: поиск расширен до ФИО + причина + специализация + индикатор.
10. [x] Report-form admin: верхний фильтр закреплен mobile-sticky и query нормализуется через shared-search.

### Что сделано в коде (итерация 18)
- `public/nrp.html`/`public/nrp.js`: общий поиск и mobile control tokens.
- `public/consumables.html`: общий поиск, расширенные поля и mobile control tokens.
- `public/red-list.html`: общий поиск, расширенные поля и mobile control tokens.
- `public/report-form-admin.html`/`public/report-form-admin.js`: sticky filters + нормализация query.

## Итерация 19 (следующие 10 задач разработки) — выполнено
1. [x] NRP: убрана пользовательская кнопка `Синхронизировать JSON` из desktop UI.
2. [x] NRP: добавлена кнопка проверки онлайн по `data/vendings.csv` на desktop.
3. [x] NRP: добавлена кнопка проверки онлайн по `data/vendings.csv` на mobile.
4. [x] NRP: добавлена отдельная вкладка `Онлайн` в mobile tabs.
5. [x] NRP: добавлена отдельная вкладка `Онлайн` в desktop tabs.
6. [x] Backend: добавлен парсинг `data/vendings.csv` по `DisplayNumber` (колонка C fallback) и `Status` (колонка I fallback).
7. [x] Backend: `GET /api/nrp?tab=online` возвращает только аппараты NRP со статусом `ok` в vendings.
8. [x] Backend: CSV-экспорт NRP поддерживает вкладку `online`.
9. [x] Frontend: online-записи получают статус `Онлайн по vendings.csv` и участвуют в bulk delete.
10. [x] Frontend: bulk delete теперь работает для вкладок `Новые` и `Онлайн` с корректным текстом подтверждения.

### Что сделано в коде (итерация 19)
- `routes/nrp.js`: проверка онлайн-аппаратов через `data/vendings.csv`, вкладка/экспорт online.
- `public/nrp.html`: кнопки проверки онлайн и вкладка `Онлайн`, удалена кнопка JSON sync.
- `public/nrp.js`: переключение во вкладку online, отображение online-счетчика и bulk delete для online.

## Итерация 20 (следующие 10 задач разработки) — выполнено
1. [x] Tasks: добавлена кнопка массового удаления выбранных задач в toolbar фильтров.
2. [x] Tasks: добавлен selection state для выбранных задач без перезагрузки страницы.
3. [x] Tasks: добавлен checkbox выбора строки в таблице задач.
4. [x] Tasks: добавлен checkbox `Выбрать все` для текущего фильтра.
5. [x] Tasks: bulk delete button показывает количество выбранных задач и выключен без выбора.
6. [x] Tasks: выбор очищается после успешного импорта задач, чтобы не удалить устаревшие записи.
7. [x] Tasks: мобильные labels таблицы обновлены под новую колонку выбора.
8. [x] Backend: добавлен `DELETE /api/tasks/bulk` для массового удаления задач.
9. [x] Backend: bulk delete валидирует ids, убирает дубли и ограничивает batch до 500 задач.
10. [x] Backend: массовое удаление пишет audit action `bulk_delete` с requested/deleted статистикой.

### Что сделано в коде (итерация 20)
- `public/tasks.html`: UI выбора строк, `select all`, bulk delete button и обработчики массового удаления.
- `routes/tasks.js`: endpoint `DELETE /api/tasks/bulk` с валидацией и аудитом.
- `tests/tasks*.test.js`: покрытие frontend markers и contract-проверка bulk delete.

## Итерация 21 (следующие 10 задач разработки) — выполнено
1. [x] NRP: добавлен новый processing status `warehouse` для аппаратов, которые нужно отметить как `На складе`.
2. [x] NRP: репозиторий научился считать отдельный счетчик `warehouse` вместе с остальными статусами.
3. [x] NRP: backend-фильтр `GET /api/nrp?tab=warehouse` возвращает только аппараты со статусом склада.
4. [x] NRP: CSV-экспорт поддерживает выгрузку вкладки `warehouse` отдельным именем.
5. [x] NRP: mobile tabs получили отдельную вкладку `На складе` со счетчиком.
6. [x] NRP: desktop tabs получили отдельную вкладку `На складе` со счетчиком.
7. [x] NRP: форма ручного добавления аппарата поддерживает стартовый статус `На складе`.
8. [x] NRP: фильтр категорий на desktop поддерживает быстрый выбор `На складе`.
9. [x] NRP: в меню строки добавлена кнопка перевода аппарата `На складе` и возврата обратно в `Новые`.
10. [x] NRP: визуальные статусы, легенда и статистика отображают складские аппараты отдельным цветом и подписью.

### Сопутствующие проверки (не считаются задачами разработки)
- Обновлены NRP frontend smoke assertions для вкладки, легенды, кнопки и статуса `warehouse`.
- Обновлен NRP API contract, который проверяет фильтр `tab=warehouse` и счетчик складских аппаратов.

## Итерация 22 (следующие 10 задач разработки) — выполнено
1. [x] NRP: добавлен массовый backend-action `POST /api/nrp/bulk/status` для смены статуса выбранных аппаратов.
2. [x] NRP: массовый backend-action принимает только разрешенные целевые статусы `new` и `warehouse`.
3. [x] NRP: массовый backend-action дедуплицирует номера аппаратов и ограничивает batch до 500 записей.
4. [x] NRP: массовая смена статуса делает preflight проверки владельца и города до обновлений, чтобы не получить частично примененный batch.
5. [x] NRP: массовая смена статуса пишет audit по каждой измененной записи и общий summary audit `bulk_status_*`.
6. [x] NRP: desktop toolbar получил массовые кнопки `На склад` и `В новые` рядом с существующим bulk delete.
7. [x] NRP: mobile list получил отдельный bulk toolbar для действий `На склад`, `В новые`, `Удалить`.
8. [x] NRP: чекбоксы выбора теперь доступны для редактируемых записей на всех вкладках, а не только в `Новые`/`Онлайн`.
9. [x] NRP: `Выбрать все` теперь работает для всех редактируемых строк текущей вкладки.
10. [x] NRP: bulk toolbar показывает количество выбранных аппаратов и скрывает действия, которые не подходят текущей вкладке.

### Сопутствующие проверки (не считаются задачами разработки)
- Расширен NRP API contract для `bulk/status`, дедупликации, смены в `warehouse`, возврата в `new` и ошибки на недопустимый статус.
- Расширен NRP frontend smoke для desktop/mobile bulk toolbar и новых client handlers.

## Итерация 23 (следующие 10 задач разработки) — выполнено
1. [x] Polygon Stats: создан новый модуль `/polygon-stats` для статистики аппаратов по выбранному полигону.
2. [x] Polygon Stats: добавлен backend service, который берет актуальный `vendings*.csv` из папки `data`.
3. [x] Polygon Stats: service читает список `.geojson` полигонов из `data/polygons` и применяет выбранный полигон к координатам аппаратов.
4. [x] Polygon Stats: из расчета исключаются аппараты с префиксами `ldx` и `nas_rus`.
5. [x] Polygon Stats: из расчета исключаются локации, название которых начинается с `@`.
6. [x] Polygon Stats: считается общее количество аппаратов в выбранном полигоне.
7. [x] Polygon Stats: считается доступность как процент аппаратов со статусом `ok` от общего количества аппаратов.
8. [x] Polygon Stats: считается процент пустых аппаратов от общего количества аппаратов.
9. [x] Polygon Stats: считается процент полных аппаратов от общего количества аппаратов.
10. [x] Polygon Stats: добавлены UI-карточки, таблица аппаратов и пункт меню для перехода в новый модуль.

### Сопутствующие проверки (не считаются задачами разработки)
- Добавлены service/API/frontend smoke проверки нового модуля статистики полигонов.
- Новый блок тестов включен в общий `npm test`.
