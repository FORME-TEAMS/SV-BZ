# Дорожная карта остаточной интеграции городов

Дата фиксации: 2026-06-20

## Цель

Город добавляется один раз через админку и после этого корректно работает во всех разделах сайта: доступы, файлы, полигоны, vendings, NRP, статистика, импорты, экспорты, scheduled-задачи, audit и диагностика.

## Правила выполнения

- Работа идёт батчами по 50 пунктов.
- Каждый батч должен оставлять проект в рабочем состоянии: тесты зелёные, поведение обратно совместимо.
- Пункты нельзя считать закрытыми без серверной проверки cityScope и хотя бы одного contract/smoke теста, если пункт меняет API или UI.
- Для каждого модуля проверяем read, write, export/import, audit и UI-индикатор города.

## Definition of Done всей интеграции

- Новый город создаётся через Settings без ручного редактирования кода.
- Для города автоматически создаются нужные папки и проверяется GeoJSON.
- Пользователь видит только города из своего cityScope.
- Admin с пустым cityScope видит все активные города.
- Все API возвращают применённый cityScope/cityScopeLabel/cityFilter.
- Все exports содержат applied city scope и не выгружают чужие города.
- Все imports показывают city preview и не применяют чужие города.
- Polygon Stats, public map, NRP, salary, tasks, daily-check, heatmap, availability, consumables, compensations и red-list работают с новым городом.
- Scheduled jobs обходят все активные города и пишут понятные ошибки по каждому городу.
- Audit и diagnostics позволяют понять, почему город не работает.

## Батч 1 — 50 пунктов стабилизации city core, polygon/vendings и доступа

### A. City core и Settings

1. Расширить модель города в `cities.json`: `folderCode`, `timezone`, `modules`, `createdAt`, `updatedAt`, `createdBy`.
2. Сохранять явный `folderCode`, а не только вычислять его из key/name.
3. Добавить `PUT /api/settings/cities/:key` для редактирования города.
4. Добавить `PATCH /api/settings/cities/:key/status` для включения/отключения города.
5. Запретить физическое удаление города из UI; использовать только `isActive=false`.
6. Добавить проверку, что `folderCode` нельзя менять, если в папке города уже есть данные.
7. Добавить endpoint `GET /api/settings/cities/:city/diagnostics`.
8. В diagnostics показывать dataDir, polygonsDir, vendings source, history/monthly paths.
9. В diagnostics показывать количество GeoJSON-файлов и ошибки чтения папок.
10. В diagnostics показывать доступность города по модулям: polygonStats, NRP, salary, tasks, dailyCheck, heatmap.
11. В Settings UI добавить таблицу городов с действиями edit/disable/diagnostics.
12. В Settings UI добавить badges активных/отключённых городов.
13. В Settings UI добавить предупреждение, если город активен, но нет GeoJSON.
14. В Settings UI добавить предупреждение, если город активен, но нет данных vendings/индекса.
15. Обновить runbook добавления города: город добавляется через админку, а не через ручное изменение `cityDirectory.js`.

### B. CityScope и единый API meta

16. Создать общий helper `services/cityMeta.js` для `cityScope`, `cityScopeLabel`, `cityFilter`, `allCities`.
17. Перевести polygon-stats с локального city meta helper на общий helper.
18. Перевести NRP на общий city meta helper.
19. Перевести salary на общий city meta helper.
20. Перевести tasks на общий city meta helper.
21. Перевести daily-check на общий city meta helper.
22. Перевести heatmap/availability на общий city meta helper.
23. Перевести consumables/compensations/red-list на общий city meta helper.
24. Добавить negative contract test: manager Москвы не читает данные Казани.
25. Добавить negative contract test: manager Москвы не меняет данные Казани.
26. Добавить negative contract test: manager Москвы не экспортирует данные Казани.
27. Добавить contract test: admin с пустым cityScope видит все активные города.
28. Добавить contract test: admin с ограниченным cityScope видит только разрешённые города.
29. Добавить code-review checklist `cityScope applied?` в security/city docs.
30. Добавить observability counter для cityScope denied по module/route/city.

### C. Polygon Stats, GeoJSON и public map

31. Зафиксировать стратегию vendings: единый `data/vendings.csv` как основной источник для всех городов.
32. Добавить `services/vendingsIndexService.js` с построением компактного индекса vendings.
33. Индексировать displayNumber, status, lat/lon, filling/dustiness, vendingType, offline duration, hidden flags.
34. Добавить metadata индекса: source file, mtime, size, rows, indexedAt, durationMs.
35. Перевести polygon-stats summary/machines/public-map на чтение из индекса, а не полный parse CSV в request path.
36. Оставить raw CSV чтение только для export, где нужны исходные колонки.
37. Добавить endpoint `GET /api/settings/vendings/diagnostics`.
38. Добавить ручной rebuild endpoint `POST /api/settings/vendings/rebuild-index`.
39. Расширить watcher vendings: если index rebuild уже идёт, новый запуск ставится в очередь, а не стартует параллельно.
40. Добавить slow-log по polygon-stats: parse/index, NRP lookup, point-in-polygon, serialization.
41. Добавить GeoJSON preview endpoint перед сохранением.
42. В GeoJSON preview проверять Polygon/MultiPolygon, координаты, замкнутые кольца, bbox и количество точек.
43. В GeoJSON upload сохранять file hash, bbox, feature count в audit.
44. Добавить архивирование старой версии GeoJSON перед overwrite.
45. Добавить rollback GeoJSON из архива.
46. Добавить admin diagnostics public-map: сколько скрыто NRP, сколько <24ч, сколько >24ч без NRP, сколько invalid coords.
47. В polygon-stats machines/export добавить `visibilityReason` для каждой скрытой/учтённой машины.
48. В excluded export добавить `nrpInDb`, `offlineDurationHours`, `availabilityImpact`, `publicMapVisibility`.
49. Добавить тест, что NRP в базе не влияет на full/empty/availability/total по выбранному полигону.
50. Добавить тест, что offline >24 без NRP ухудшает availability и появляется на public map.

## Батч 2 — 50 пунктов cityScope для operational modules

51. Consumables: записывать cityScope denied в observability для read/write/export.
52. Consumables: forbidden create/update/delete/status не должен доходить до бизнес-SQL.
53. Compensations: записывать cityScope denied в observability для stats/people/download/create/delete.
54. Compensations: forbidden create/delete не должен доходить до бизнес-SQL.
55. Red-list: записывать cityScope denied в observability для read/write/export.
56. Red-list: forbidden create/update/delete/indicator не должен доходить до бизнес-SQL.
57. NRP: унифицировать cityScope denied через общий observability helper.
58. NRP: forbidden create/update/delete/resolve/export не должен доходить до бизнес-SQL/file write.
59. Salary: добавить negative contract test для чужого города в upload/calculate.
60. Salary: forbidden upload не должен парсить файл дальше city preview.
61. Tasks: добавить coverage для sync-by-category по чужому городу.
62. Tasks: добавить coverage для template/import по cityScope.
63. Daily-check: добавить negative contract test для чужого города в collect/report/export.
64. Daily-check: forbidden collect/report не должен читать чужие polygon/vendings files.
65. Heatmap: добавить negative contract test для чужого города в preview/export.
66. Heatmap: forbidden upload/export не должен читать чужие files.
67. Availability-map: добавить negative contract test для чужого города в preview/export.
68. Availability-map: forbidden preview/export не должен читать чужие files.
69. Polygon machine filter: добавить negative contract test для чужого города.
70. Polygon machine filter: forbidden operations не должны читать чужие files.
71. Report-form admin: проверить cityScope для stats/debug/csv metrics.
72. Report-form public/admin: cityScope в audit payload для всех действий.
73. Street-workers: добавить cityScope negative read/write/export tests.
74. Street-workers: forbidden writes не должны доходить до SQL.
75. Location bookings: добавить cityScope negative read/write tests.
76. Location bookings: forbidden writes не должны доходить до SQL.
77. Workshifts/source routes: проверить city meta и cityScope diagnostics.
78. Bookings source: проверить cityScope meta/export.
79. FinanceOps UI: показать applied city badge во всех tabs.
80. FinanceOps UI: добавить empty state при недоступном cityScope.
81. NRP UI: показать applied city badge и forbidden city message.
82. Salary UI: показать city preview перед расчётом и applied city badge.
83. Tasks UI: показать applied city badge для list/export/import.
84. Daily-check UI: показать applied city badge для report/export.
85. Heatmap UI: показать applied city badge для preview/export.
86. Availability UI: показать applied city badge для preview/export.
87. Public map admin diagnostics: добавить ссылку из Settings diagnostics.
88. City diagnostics: включить counters cityScope denied по модулю.
89. Audit export: добавить applied city scope для всех operational exports.
90. Import preview: показывать unknown/forbidden city rows по всем CSV imports.
91. Scheduled tasks: обходить active cities и писать per-city errors.
92. Scheduled tasks: не падать всем job при ошибке одного города.
93. Health/ready: добавить summary по missing per-city data для active cities.
94. Logs: унифицировать module/route/city/user поля для cityScope denied.
95. Docs: обновить cityScope checklist примерами для operational modules.
96. Docs: добавить runbook расследования "почему город не виден".
97. Tests: добавить shared helper для cityScope negative API scenarios.
98. Tests: добавить shared matcher "no SQL after forbidden city".
99. Tests: добавить cityScope matrix по modules/read/write/export/import.
100. Batch 2 closure: полный `npm test` и обновление roadmap progress.

## Следующие батчи

- Батч 3: закрыть imports/exports/audit/observability по всем модулям.
- Батч 4: UI consistency: общий city badge, empty states, city columns, mobile checks.
- Батч 5: production hardening: rollback, diagnostics dashboards, runbooks, load tests, memory profiling.

## Прогресс выполнения

- 2026-06-20: начато выполнение Батча 1; закрыта основа пунктов 1–2 — модель города сохраняет явный `folderCode`, `timezone`, `modules`, `createdAt`, `updatedAt`, `createdBy`, а не только вычисляет код папки из `key`/`name`.
- 2026-06-20: закрыта основа пунктов 3–4 — добавлены server-side операции редактирования города и включения/отключения города через Settings API.
- 2026-06-20: закрыта UI-основа пунктов 5, 11–12 — таблица городов в Settings показывает статус, не удаляет города физически и даёт действие включить/отключить город.
- 2026-06-20: закрыта основа пункта 6 — server-side редактирование запрещает менять `folderCode`, если в текущей папке города уже есть данные.
- 2026-06-20: закрыта API-основа пунктов 7–10 — добавлен diagnostics endpoint города с путями data/polygons/vendings/history/monthly, счётчиками GeoJSON и предупреждениями.
- 2026-06-20: закрыта UI-основа пунктов 13–14 — в Settings добавлена кнопка диагностики города, которая показывает предупреждения по отсутствующим GeoJSON/vendings данным.

- 2026-06-20: закрыт пункт 15 — runbook добавления города обновлён под Settings UI, диагностику города и безопасный rollback без физического удаления.
- 2026-06-20: начата основа пунктов 16–17 — добавлен общий `services/cityMeta.js`, polygon-stats переведён на общий city meta helper, frontend summary load явно обновляет city meta из summary payload.
- 2026-06-20: начата основа пункта 18 — NRP route переведён на общий `services/cityMeta.js` helper для `cityScope`, `cityScopeLabel`, `cityFilter`.
- 2026-06-20: начата основа пункта 19 — salary route переведён на общий `services/cityMeta.js` helper, чтобы `cityScope`, `cityScopeLabel` и `cityFilter` формировались единообразно с polygon-stats и NRP.
- 2026-06-20: начата основа пункта 20 — tasks route переведён на общий `services/cityMeta.js` helper, сохранив city meta в `/api/tasks/meta`, filtered CSV export и audit export payload.
- 2026-06-20: начата основа пункта 21 — daily-check route переведён на общий `services/cityMeta.js` helper, сохранив city meta в polygons/config/report/collect responses и frontend CSV export.
- 2026-06-20: начата основа пункта 22 — heatmap и availability-map routes переведены на общий `services/cityMeta.js` helper с сохранением city meta в responses, audit и frontend export context.
- 2026-06-20: начата основа пункта 23 — consumables, compensations и red-list routes переведены на общий `services/cityMeta.js` helper с сохранением city meta в meta endpoints, CSV exports и audit payloads.
- 2026-06-20: закрыта основа пункта 24 — добавлен negative contract test, подтверждающий что manager Москвы не читает задачи Казани и запрос не доходит до SELECT бизнес-строк.
- 2026-06-20: закрыта основа пунктов 25–26 — negative contract test расширен проверками, что manager Москвы не создаёт/не обновляет задачи Казани и не экспортирует строки Казани.
- 2026-06-20: закрыта основа пунктов 27–28 — добавлен contract test для admin без cityScope (видит все активные города) и admin с ограниченным cityScope (видит только разрешённые города) через общий city meta payload.
- 2026-06-20: закрыта основа пункта 29 — в `docs/city-scope.md` добавлен code-review checklist `cityScope applied?` для read/write/export/import/audit/observability.
- 2026-06-20: закрыта основа пункта 30 — observability `cityScopeDenied` получил детализацию по module/route/city, tasks route пишет denial до DB/file операций, health отдаёт новый breakdown.
- 2026-06-20: закрыта основа пунктов 31–34 — стратегия vendings зафиксирована как единый root `/data/vendings*.csv`, добавлен `services/vendingsIndexService.js` с компактным индексом displayNumber/status/lat/lon/filling/dustiness/type/offline/hidden и metadata source/mtime/size/rows/indexedAt/durationMs.
- 2026-06-20: начата основа пункта 35 — polygon-stats summary/machines/public-map читает rows из vendings index для request path, raw CSV остаётся для excluded/raw export.
- 2026-06-20: закрыта основа пунктов 37–38 — добавлены Settings API `GET /api/settings/vendings/diagnostics` и `POST /api/settings/vendings/rebuild-index` с audit rebuild.
- 2026-06-20: закрыта основа пункта 39 — watcher vendings получил queued prewarm: если rebuild/index warm уже идёт, следующий запуск ставится в очередь и выполняется сразу после текущего.
- 2026-06-20: закрыта основа пункта 40 — polygon-stats routes пишут slow-log/operation_duration для NRP lookup, index+point-in-polygon path и serialization по route/city.
- 2026-06-20: закрыта основа пунктов 41–45 — Settings API получил GeoJSON preview с проверкой Polygon/MultiPolygon, координат, замкнутых колец, bbox/point count/hash; upload возвращает hash/bbox/feature count, архивирует предыдущую версию перед overwrite и поддерживает rollback из `.archive`.
- 2026-06-20: закрыта основа пункта 46 — добавлен admin diagnostics endpoint public-map с counts по hidden NRP, offline <24ч, offline >24ч без NRP и invalid coords.
- 2026-06-20: закрыта основа пунктов 47–48 — polygon-stats machines возвращает `visibilityReason`, а excluded export дополняется `nrpInDb`, `offlineDurationHours`, `availabilityImpact`, `publicMapVisibility`.
- 2026-06-20: закрыта основа пунктов 49–50 — тесты фиксируют, что online NRP в базе не меняет selected-polygon full/empty/availability/total, а offline >24 без NRP ухудшает availability и появляется на public map.
- 2026-06-20: начат Батч 2, закрыта основа пунктов 51–56 — consumables, compensations и red-list пишут cityScope denied в observability для forbidden city access; contract test проверяет forbidden read/create и отсутствие бизнес-SQL для forbidden create.
- 2026-06-20: закрыта основа пунктов 57–58 — NRP route пишет детализированный cityScope denied по module/route/city/user для read/export/write denials; contract test фиксирует forbidden read/export/create и отсутствие записи чужой NRP.
- 2026-06-21: закрыта основа пунктов 59–60 — salary upload проверяет forbidden city до salary settings/calculation, пишет cityScope denied в observability, удаляет временный upload и contract test фиксирует отсутствие запуска salary calculation.
- 2026-06-21: закрыта основа пунктов 61–62 — tasks `sync/by-category` проверяет `cityScope` до `ensureTasksTables`/SQL/vendings-файлов, `template.csv` подставляет первый разрешённый город, contract test фиксирует forbidden sync без SQL и `cityScopeDeniedByTarget`.
- 2026-06-21: закрыта основа пунктов 63–64 — daily-check пишет `cityScopeDeniedByTarget` для forbidden polygons/config/report/collect и contract test фиксирует 403 без создания чужих state/config files.
- 2026-06-21: закрыта основа пунктов 65–66 — heatmap пишет `cityScopeDeniedByTarget` для forbidden files/polygons/operations/upload, contract test фиксирует 403 и отсутствие чтения/записи чужой city data dir.
- 2026-06-21: закрыта основа пунктов 67–68 — availability-map пишет `cityScopeDeniedByTarget` для forbidden polygons/preview, contract test фиксирует 403 и отсутствие чтения чужих polygon/data files.
- 2026-06-21: закрыта основа пунктов 69–70 — polygon-machine-filter пишет `cityScopeDeniedByTarget` для forbidden polygons/filter, contract test фиксирует 403 и отсутствие чтения чужих polygon/vendings files.
- 2026-06-21: закрыта основа пунктов 71–72 — report-form admin list/debug/export/status-denial пишет `cityScopeDeniedByTarget`, audit denial/status payload получает applied city scope, contract test фиксирует forbidden stats/export/status counters.

- 2026-06-21: закрыта основа пунктов 73–74 — street-workers пишет `cityScopeDeniedByTarget` для forbidden read/export/create/delete, contract test фиксирует 403 без DB/file access для чужого города.

- 2026-06-21: закрыта основа пунктов 75–76 — location-bookings проверяет `cityScope` до availability/admin list/public create, пишет `cityScopeDeniedByTarget`, contract test фиксирует forbidden read/write без SQL.

- 2026-06-21: закрыта основа пунктов 77–78 — bookings/workshifts source пишет `cityScopeDeniedByTarget` для forbidden source/zones read и zone create, contract test фиксирует 403 до чтения workshifts dir.

- 2026-06-21: закрыта основа пунктов 79–80 — FinanceOps tabs (compensations/consumables/red-list) показывают applied city badge и отдельный empty state, если meta явно вернула пустой список доступных городов для `cityScope`; frontend regression tests фиксируют badge/empty-state wiring во всех трёх tabs.

- 2026-06-21: закрыта основа пунктов 81–82 — NRP UI показывает явное forbidden-city сообщение рядом с applied city badge при 403 по cityScope, Salary UI показывает preview выбранного города/типа файла/CSV до расчёта и использует API `cityScopeLabel` для applied badge после расчёта.
- 2026-06-21: закрыта основа пунктов 83–84 — Tasks UI показывает applied city badge для list/export/import, Daily-check UI показывает applied city badge для report/export и обновляет его перед CSV export.
- 2026-06-21: закрыта основа пунктов 85–86 — Heatmap UI и Availability UI показывают applied city badge отдельно для preview и GeoJSON export, обновляя export badge перед скачиванием.
- 2026-06-21: закрыта основа пункта 87 — Settings city diagnostics показывает ссылку на `Public map diagnostics` с выбранным городом и state=problem.
- 2026-06-21: закрыта основа пункта 88 — Settings city diagnostics включает `observability.cityScopeDenied` с counters по module и target для выбранного города.
- 2026-06-21: закрыта основа пункта 89 — polygon-stats operational exports пишут audit events с applied city scope, city filter, exportedCities/files и количеством строк.
- 2026-06-21: закрыта основа пункта 90 — NRP CSV import preview показывает unknown/forbidden city rows, а bulk upload блокирует строки с unknown/forbidden city до записи.
- 2026-06-21: закрыта основа пунктов 91–92 — scheduled jobs используют общий runner по всем active cities, возвращают per-city errors и продолжают выполнение остальных городов при ошибке одного города; scheduler test фиксирует частичный успех и ошибку отдельного города.
