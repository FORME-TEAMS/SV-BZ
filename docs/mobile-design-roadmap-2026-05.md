# Дорожная карта мобильного дизайна проекта

Обновлено: 2026-05-16

## Цель

Сделать мобильную версию приложения цельной и удобной без регресса desktop-сценариев. Приоритет — расписание: на телефоне дни должны быть читаемыми сверху, исполнители/слоты не должны превращаться в сжатую desktop-таблицу, а действия администратора должны оставаться доступными одним пальцем.

## Границы

### Входит

- `public/schedule.html`, `public/schedule.js`, `public/schedule-utils.js` — главный приоритет.
- Мобильные состояния страниц `tasks`, `settings`, `nrp`, `salary`, `compensations`, `consumables`, `red-list`, `report-form`, `report-form-admin`.
- Общие mobile tokens/patterns: spacing, cards, sticky controls, touch targets, empty/error/loading states.
- Smoke/contract tests, которые фиксируют структуру mobile UI и отсутствие legacy inline-паттернов.

### Не входит

- Тепловая карта: не менять `public/heatmap.html`, `public/heatmap.js`, `routes/heatmap.js`, `services/heatmapService.js`, `tests/heatmap*.test.js`.
- Переписывание backend-логики без отдельной причины. Backend трогаем только для тестов/контрактов или если UI требует недостающий API.
- Большие визуальные эксперименты без smoke-test и rollback-плана.

## Принципы дизайна

1. **Mobile-first для изменяемых страниц**: на ширине `<=768px` пользователь видит карточки/rails, а не принудительную desktop-таблицу.
2. **Desktop не ломаем**: существующие desktop grids/tables остаются доступными на планшетах/desktop.
3. **Одна визуальная система**: радиусы, shadows, spacing, кнопки, статусы и error states должны быть одинаковыми на всех страницах.
4. **Sticky только полезный**: sticky header/rail не должен перекрывать контент; горизонтальный scroll должен иметь явные карточки/chips.
5. **Доступность**: `aria-live` для статусов, `Esc`/backdrop close для modal flows, focus restore после закрытия.
6. **Проверяемость**: каждое изменение mobile layout фиксируется smoke-test или coverage-test.

## Текущий baseline на 2026-05-16

- Старая дорожная карта `project-roadmap-2026-05-no-heatmap.md` закрыта.
- Для расписания уже добавлены sticky week rail, performer cards и compact slot/off-day cards.
- Finance pages имеют mobile-safe table/card labels и smoke coverage.
- Tasks/settings/report-form admin имеют `aria-live`/loading/error coverage.
- В контейнере сейчас нет browser renderer (`chromium`/`playwright`/`wkhtmltoimage`), поэтому визуальные скриншоты нужно делать в окружении с браузером или добавить browser dependency отдельным PR.

## Как работать с этой картой

- Работать всегда итерациями по 10 пунктов: каждый этап и блок `Ближайшие 10 задач` должен содержать ровно 10 чекбоксов.
- Не начинать следующий набор задач, пока текущая десятка не закрыта или явно не перенесена в отдельный scoped backlog с причиной.
- Один PR закрывает только один небольшой пункт или связанный набор пунктов внутри текущей десятки.
- Если изменение затрагивает несколько страниц, сначала обновить общий pattern/tokens, затем переносить страницы по одной.
- После каждого PR обновлять статус пункта в этой карте: `[ ]` → `[x]`, добавляя ссылку на PR/коммит в соседней строке при необходимости.
- Любой новый mobile pattern должен иметь smoke/coverage test до перехода к следующей странице.
- Heatmap остаётся baseline-зоной: её тесты можно запускать, но файлы heatmap не менять в рамках этой карты.

## Карта этапов и ожидаемые результаты

| Этап | Фокус | Выходной результат | Критерий перехода дальше |
| --- | --- | --- | --- |
| 0 | Инвентаризация и дизайн-токены | Зафиксирован baseline, viewport targets, список переиспользуемых классов | Понятно, какие страницы меняются и какие файлы запрещены к изменению |
| 1 | Расписание | Mobile schedule читается как карточки/rails, а не как сжатая таблица | Smoke-test покрывает week rail, day-card, slot-card и admin actions |
| 2 | Общая mobile design system | Общие классы и токены переиспользуются страницами | Новые страницы не копируют page-specific CSS без причины |
| 3 | Остальные страницы | CRUD/upload/finance/report flows адаптированы под телефон | Для каждой изменённой страницы есть smoke/coverage test |
| 4 | Backend/API checks | Mobile flows подтверждены контрактами API и error states | `npm test` проходит, API gaps описаны или закрыты |
| 5 | Visual QA и релиз | Есть ручные сценарии, screenshots/workflow и release notes | Проверены viewport targets и accessibility чеклист |
| 6 | Пост-релизная стабилизация | Собраны дефекты, метрики и follow-up backlog | Критичные mobile-регрессии закрыты или вынесены в scoped roadmap |

## Этап 0 — Инвентаризация и подготовка

Цель: перед началом активной верстки зафиксировать текущую картину, чтобы улучшения были последовательными и проверяемыми.

1. [ ] Проверить список страниц и подтвердить, какие mobile flows реально используются на телефонах.
2. [ ] Снять baseline по viewport targets: 360×800, 390×844, 430×932, 768×1024.
3. [ ] Зафиксировать запрещённые к изменению файлы heatmap в каждом PR checklist.
4. [ ] Найти дублирующиеся mobile CSS patterns в `public/*.html` и `public/style.css`.
5. [ ] Составить список общих статусов: loading, empty, error, success, permission denied.
6. [ ] Проверить наличие `aria-live`, keyboard close и focus restore в modal flows.
7. [ ] Определить, где нужны cards, где rails, а где table остается допустимой на tablet.
8. [ ] Добавить или обновить smoke-test только для baseline-структуры, без визуальных предположений.
9. [ ] Описать screenshot workflow или явно зафиксировать ограничение окружения без браузера.
10. [ ] После инвентаризации выбрать первый scoped PR из этапа 1.

## Этап 1 — Расписание mobile redesign

Цель: довести расписание до красивого и устойчивого mobile UX.

1. [x] Сделать week rail интерактивным: tap по дню скроллит все performer cards к соответствующему day-card.
2. [x] Добавить визуальный индикатор текущего дня и выбранного дня в week rail.
3. [x] Добавить компактный режим performer card: ФИО + ближайшая смена + раскрытие недели.
4. [x] Добавить sticky actions bar на mobile: поиск, роль, дата, обновить.
5. [x] Разделить empty states: нет исполнителей, нет слотов, ошибка источника CSV, нет зон.
6. [x] Улучшить manual day-status actions на mobile: full-width buttons и понятные labels.
7. [x] Добавить `aria-label`/`aria-describedby` для day-card и slot-card.
8. [x] Добавить smoke-test на наличие mobile schedule rail/card/action структуры.
9. [x] Добавить visual QA checklist для расписания: 360px, 390px, 430px, tablet.
10. [x] Если доступен browser renderer, добавить screenshot artifact для schedule mobile. В текущем контейнере renderer не установлен; ограничение зафиксировано в `docs/mobile-ux-checklist.md`.

## Этап 2 — Общая mobile design system

Цель: унифицировать внешний вид и поведение по всему проекту.

1. [x] Вынести общие mobile tokens в `public/style.css`: spacing, card radius, sticky rail, status chip, bottom actions.
2. [x] Описать CSS-классы для mobile cards: `.app-mobile-card`, `.app-mobile-rail`, `.app-mobile-actions`.
3. [x] Привести buttons к единому min-height `44px` и focus-visible стилю.
4. [x] Привести input/select в filters к единому mobile layout.
5. [x] Добавить общий helper/class для horizontal chip rail.
6. [x] Убрать page-specific дубли там, где можно заменить общими классами.
7. [x] Обновить smoke-tests на запрет новых inline `style=` в изменяемых mobile sections.
8. [x] Обновить `docs/mobile-ux-checklist.md` как living checklist.
9. [x] Добавить таблицу соответствия: page → mobile pattern → test.
10. [x] Зафиксировать DoD для mobile PR: states, accessibility, screenshots/tests.

## Этап 3 — Mobile pages polish

Цель: пройти основные страницы и привести их к единому уровню.

1. [x] `tasks`: улучшить mobile filters/action panel и сделать import block менее тяжёлым.
2. [x] `settings`: добавить mobile cards для users/zones вместо широкой таблицы.
3. [x] `nrp`: проверить mobile action menu, pagination, upload modal и source badges.
4. [x] `salary`: проверить upload/results cards и подсказки по CSV.
5. [x] `compensations`: улучшить period picker и CSV action на mobile.
6. [x] `consumables`: проверить modal form, status select и delete action на 360px.
7. [x] `red-list`: улучшить filters rail и indicator select touch area.
8. [x] `report-form`: проверить file input, validation messages и success state.
9. [x] `report-form-admin`: улучшить filters/pagination/status controls на mobile.
10. [x] Добавить smoke coverage для каждой страницы, где менялся mobile layout.

## Этап 4 — Backend/API checks для mobile flows

Цель: убедиться, что mobile UI не маскирует backend/API проблемы.

1. [x] Прогнать `npm test` после каждого mobile PR.
2. [x] Проверить schedule API contracts: source, range, workers, day-status.
3. [x] Проверить permission denied flows на mobile actions.
4. [x] Проверить CSV export/download actions на mobile controls.
5. [x] Проверить upload limits и ошибки на публичной форме.
6. [x] Проверить loading/retry states при 500/403/401/429.
7. [x] Добавить недостающие contract tests только там, где UI выявил пробел API.
8. [x] Проверить, что heatmap tests не менялись и проходят как baseline.
9. [x] Проверить, что health/readiness не деградировали после UI changes.
10. [x] Обновить runbook, если появился новый ручной mobile QA step.

## Этап 5 — Visual QA и релизная готовность

Цель: сделать mobile redesign проверяемым перед релизом.

1. [x] Подготовить manual QA сценарий для schedule mobile: поиск, роль, дата, refresh, day-status edit (`docs/mobile-visual-qa.md`).
2. [ ] Подготовить manual QA сценарий для CRUD pages: tasks/settings/finance/red-list.
3. [ ] Подготовить manual QA сценарий для uploads: NRP/report-form/salary.
4. [ ] Добавить список viewport targets: 360×800, 390×844, 430×932, 768×1024.
5. [ ] Добавить browser screenshot workflow, если окружение позволит.
6. [ ] Проверить контраст/читабельность статусов и chips.
7. [ ] Проверить scroll traps: modal, horizontal rails, page scroll.
8. [ ] Проверить focus restore после modal close.
9. [ ] Проверить отсутствие новых inline handlers/styles.
10. [ ] Выпустить mobile redesign release notes с known limitations.

## Этап 6 — Пост-релизная стабилизация

Цель: после выката не потерять найденные проблемы и отделить bugfixes от новой функциональности.

1. [ ] Собрать mobile feedback от администраторов и исполнителей за первую неделю.
2. [ ] Разделить замечания на regressions, usability improvements и новые features.
3. [ ] Проверить observability logs на рост 4xx/5xx в mobile flows.
4. [ ] Проверить, что readiness/health не деградируют после UI-heavy PR.
5. [ ] Закрыть критичные regressions отдельными small PR с тестом на каждый дефект.
6. [ ] Обновить `docs/mobile-ux-checklist.md` по итогам ручной проверки.
7. [ ] Добавить known limitations в release notes, если часть UX перенесена.
8. [ ] Подтвердить, что desktop сценарии не получили layout regressions.
9. [ ] Сформировать backlog следующего цикла только из незакрытых низкоприоритетных задач.
10. [ ] Закрыть эту roadmap отдельным commit/PR после выполнения Definition of Done.

## Ближайшие 10 задач

Статус на 2026-05-16: Visual QA и релизная готовность начаты; schedule mobile manual QA сценарий зафиксирован в `docs/mobile-visual-qa.md`.

1. [x] Подготовить manual QA сценарий для schedule mobile: поиск, роль, дата, refresh, day-status edit (`docs/mobile-visual-qa.md`).
2. [ ] Подготовить manual QA сценарий для CRUD pages: tasks/settings/finance/red-list.
3. [ ] Подготовить manual QA сценарий для uploads: NRP/report-form/salary.
4. [ ] Добавить список viewport targets: 360×800, 390×844, 430×932, 768×1024.
5. [ ] Добавить browser screenshot workflow, если окружение позволит.
6. [ ] Проверить контраст/читабельность статусов и chips.
7. [ ] Проверить scroll traps: modal, horizontal rails, page scroll.
8. [ ] Проверить focus restore после modal close.
9. [ ] Проверить отсутствие новых inline handlers/styles.
10. [ ] Выпустить mobile redesign release notes с known limitations.

## Definition of Done

- `npm test` проходит.
- Heatmap-файлы не изменены.
- Для mobile layout есть smoke/coverage test.
- Для perceptible web UI change есть screenshot или явное объяснение, почему в окружении нет renderer.
- На mobile нет новых inline `onclick`, browser `alert/confirm`, несанкционированных `style=`.
- Loading/error/empty states видны без desktop-only cues.
