# Frontend Roadmap (Project-wide)

> Заменено с модульной карты `report-form` на общую фронтовую дорожную карту по всему проекту.
> Текущий фокус: **Этап A / Пункт 1**.

## Формат статусов
- [x] выполнено
- [~] в работе (текущий)
- [ ] запланировано

---

## Этап A — Базовая архитектура фронта (все страницы)
- [~] Унифицировать структуру страниц (layout + header + cards + actions) для всех модулей
- [ ] Вынести общие UI-компоненты (toast, confirm, modal, empty, loading) в общий модуль
- [~] Вынести общий API-клиент для всех страниц (единый request/safeJson/error contract)
- [~] Ввести единый state-менеджмент фильтров (query params + restore on load)
- [~] Подключить общие утилиты в `ui-utils.js` без дублирования между страницами

## Этап B — Единая дизайн-система
- [ ] Нормализовать размеры/отступы/радиусы/кнопки/формы по токенам `style.css`
- [ ] Убрать inline-style из страниц (`tasks`, `consumables`, `report-form-admin`, `report-form` и др.)
- [ ] Сделать единые таблицы desktop + card-view mobile для всех модулей
- [ ] Ввести единые состояния кнопок: default/loading/disabled/danger
- [ ] Ввести единые состояния данных: loading/empty/error/retry

## Этап C — Мобильный UX по всему проекту
- [ ] Проверить все страницы на mobile breakpoints (<=768px)
- [ ] Привести фильтры/формы к single-column mobile layout
- [ ] Добавить sticky-actions на мобильных формах (где необходимо)
- [ ] Убрать системные alert/confirm на всех страницах
- [~] Добавить keyboard-accessibility (Esc close modals, focus management)

## Этап D — Производительность и большие списки
- [ ] Ввести server-side pagination/sort/search во всех списках с крупными данными
- [ ] Ввести debounce/throttle для поисковых полей во всех таблицах
- [ ] Добавить lazy-load/virtualized rendering при необходимости
- [ ] Добавить кэширование справочников (категории/списки)
- [ ] Сделать единый паттерн prefetch для часто открываемых страниц

## Этап E — Надёжность и тесты фронта
- [ ] Добавить smoke e2e-сценарии критичных пользовательских флоу
- [ ] Добавить unit tests для общих UI/API модулей
- [ ] Добавить visual regression baseline для ключевых страниц
- [ ] Проверить и стандартизировать обработку ошибок API на всех страницах
- [ ] Обновить документацию frontend-конвенций для команды

---

## Что уже реально сделано (кратко)
- [x] Выделены отдельные JS-файлы для `report-form` и `report-form-admin`
- [x] Добавлен общий helper `public/report-form-api.js`
- [x] Улучшены состояния/пагинация/сортировка/статистика в `report-form-admin`
- [x] Добавлен модальный просмотр фото и UX-улучшения

---

## Следующие 10 задач (проект-wide)
1. Пройти `tasks.html` и вынести повторяющиеся UI-паттерны в общий слой.
2. Пройти `consumables.html` и унифицировать кнопки/инпуты/таблицы под единые классы.
3. Пройти `nrp.html/js` и унифицировать loading/empty/error.
4. Вынести общий toast/confirm modal в один модуль для всех страниц.
5. Создать единый frontend API helper не только для report-form.
6. Подключить query-param state восстановление в одной крупной странице (pilot: tasks).
7. Убрать inline style-остатки в `report-form-admin.html`.
8. Добавить единый retry-pattern на сетевых ошибках в списках.
9. Подготовить checklist mobile UX-аудита для всех модулей.
10. Обновить этот roadmap с прогрессом по всем модулям, не только report-form.


### 2026-05-12 (итерация по multi-module)
- Добавлен общий `public/frontend-api.js` (safeJson/request/getJson).
- Подключен в `tasks.html` и `consumables.html`.
- Частично переведены загрузчики списков на единый API helper (`AppApi.getJson`).

- URL-state для report-form-admin добавлен (restore + replaceState).

- Добавлен быстрый сброс фильтров в report-form-admin (с очисткой URL-state).

- Добавлены includeDeleted фильтры (API + UI) и upload guardrails (type/size/errors).

- tasks: URL-state sync/restore + reset filters + improved empty-state реализованы.

- consumables: URL-state sync/restore + reset/retry фильтров реализованы.

- nrp: подключен frontend-api, добавлен debounce поиска и retry кнопка.

- Исправлена совместимость миграции 006 для MySQL (без duplicate column ошибок).
- nrp: добавлены loading/error состояния таблицы с retry-подсказкой.


### 2026-05-12 (итерация: 10 задач, project-wide)
1. ✅ Добавлен общий модуль URL-state: `public/url-state.js`.
2. ✅ Подключен `url-state.js` в `tasks.html`.
3. ✅ Подключен `url-state.js` в `consumables.html`.
4. ✅ `tasks`: чтение query-state переведено на `UrlState.read(...)`.
5. ✅ `tasks`: запись query-state переведена на `UrlState.write(...)`.
6. ✅ `consumables`: чтение query-state переведено на `UrlState.read(...)`.
7. ✅ `consumables`: запись query-state переведена на `UrlState.write(...)`.
8. ✅ `tasks`: убран inline-style у toolbar-блока фильтров (`task-toolbar-spaced`).
9. ✅ `consumables`: убраны inline-style у toolbar и кнопки сохранения в модалке.
10. ✅ Добавлен общий чеклист mobile UX: `docs/mobile-ux-checklist.md`.

**Следующие 10 задач**
1. `nrp`: вынести URL-state в `UrlState` helper (поиск/табы/страница).
2. `nrp`: добавить явный empty-state для таблиц mobile/desktop.
3. `nrp`: добавить error-row с retry в обе таблицы.
4. `tasks`: убрать inline-style в footer кнопки модалки.
5. `tasks`: вынести inline-style `category` select из modal grid.
6. `consumables`: добавить `Esc`-закрытие modal с возвратом фокуса.
7. `consumables`: добавить более явный retry-text в error-state таблицы.
8. `style.css`: добавить shared utility классы для modal footer/buttons.
9. Подключить shared utility классы в `report-form-admin`/`report-form`.
10. Обновить roadmap-статусы Этапов A/B/C после выполнения.


### 2026-05-12 (итерация: следующие 10 задач)
1. ✅ `tasks`: убран inline-style у footer кнопки модалки (`task-modal-footer`, `task-btn-primary-wide`).
2. ✅ `tasks`: вынесен inline-style `category` select в класс `task-grid-full`.
3. ✅ `consumables`: добавлено закрытие modal по `Esc`.
4. ✅ `consumables`: добавлен возврат фокуса к кнопке открытия после закрытия modal.
5. ✅ `consumables`: улучшен error-row с подсказкой retry.
6. ✅ `nrp.html`: подключен общий helper `url-state.js`.
7. ✅ `nrp.js`: добавлено восстановление `tab/search` из URL-state.
8. ✅ `nrp.js`: добавлена запись `tab/search` в URL-state при рендере.
9. ✅ `nrp.js`: добавлен empty-state для таблиц mobile/desktop.
10. ✅ `nrp.js`: добавлен error-state с retry-подсказкой для таблиц mobile/desktop.

**Следующие 10 задач**
1. Вынести повторяющиеся modal utility-классы из pages в `style.css`.
2. Подключить modal utility-классы в `report-form-admin` и `report-form`.
3. `nrp`: синхронизировать page в URL-state (`np`).
4. `nrp`: добавить restore active tab button class при старте из URL.
5. `tasks`: добавить `Esc`-закрытие модалки с возвратом фокуса.
6. `tasks`: добавить более явный error-state + retry row в таблице.
7. `consumables`: убрать inline-style у полей modal grid (`data-item`, `data-status`).
8. `consumables`: добавить aria-live для table status сообщений.
9. Обновить `docs/mobile-ux-checklist.md` по факту закрытых пунктов.
10. Обновить статусы Этапов A/B/C в roadmap.


### 2026-05-12 (итерация: еще 10 задач)
1. ✅ Добавлены shared utility-классы в `style.css` (modal/footer/buttons/grid).
2. ✅ `tasks`: modal footer/button и full-width select переведены на shared utility-классы.
3. ✅ `tasks`: добавлено закрытие модалки по `Esc`.
4. ✅ `tasks`: добавлен возврат фокуса после закрытия модалки.
5. ✅ `tasks`: улучшен error-row текст с retry-подсказкой.
6. ✅ `consumables`: убраны inline-style у `data-item` и `data-status`.
7. ✅ `consumables`: добавлен `aria-live` статус таблицы.
8. ✅ `nrp`: добавлен sync `np` (page) в URL-state.
9. ✅ `nrp`: добавлен restore active tab class при старте из URL-state.
10. ✅ Обновлены roadmap/checklist статусы по A/C этапам.


### 2026-05-12 (итерация: 10 задач (admin/report-form polish))
1. ✅ `report-form-admin.html`: подключен `url-state.js`.
2. ✅ `report-form-admin.js`: readState переведен на `UrlState.read`.
3. ✅ `report-form-admin.js`: writeState переведен на `UrlState.write`.
4. ✅ Исправлен delete-flow: убран `alert`, добавлен `showToast` (и убран `resp` undefined).
5. ✅ Исправлен saveCfg error fallback (`resp` undefined -> safe message).
6. ✅ `confirmAction`: добавлено закрытие по `Esc`.
7. ✅ `photoModal`: добавлен focus restore при закрытии.
8. ✅ `report-form-admin`: `pageInfo` получил `aria-live=polite`.
9. ✅ Убрана часть inline-style в `report-form-admin.html` через новые CSS-классы.
10. ✅ Startup catch для `loadCfg()` теперь показывает toast-ошибку.

**Следующие 10 задач**
1. Убрать remaining inline-style из `report-form.html` заголовков.
2. Убрать remaining inline-style из `report-form-admin` (точечно).
3. Вынести `read/write state` хелпер в общий util для admin pages.
4. Добавить unit-тесты для `url-state.js`.
5. Добавить smoke test сценарий для `report-form-admin` фильтров+url-state.
6. Добавить retry отдельный для `loadCfg` (не только `loadRows`).
7. Добавить визуальный banner ошибки рядом с config блоком.
8. Нормализовать modal close handlers во всех страницах через один helper.
9. Привести `nrp.js` структуру обработчиков к более читаемому виду (без вложенности).
10. Обновить roadmap-статусы A/B/C по факту итерации.

### 2026-05-12 (итерация: 10 задач по roadmap)
1. ✅ `report-form.html`: убран inline-style из заголовка формы (`rf-title`).
2. ✅ `report-form.html`: убран inline-style из подзаголовка (`rf-subtitle`).
3. ✅ `style.css`: добавлен общий класс `rf-title` для заголовков формы.
4. ✅ `style.css`: добавлен общий класс `rf-subtitle` для подзаголовков формы.
5. ✅ `report-form-admin.html`: добавлен визуальный `cfgError` banner возле блока config.
6. ✅ `report-form-admin.html`: добавлена кнопка retry `retryCfg` для `loadCfg`.
7. ✅ `report-form-admin.js`: добавлен helper `toggleConfigError` для единого управления banner/retry.
8. ✅ `report-form-admin.js`: startup catch `loadCfg` теперь показывает banner + корректный toast без дублей.
9. ✅ `report-form-admin.js`: добавлен retry-flow для `loadCfg` по кнопке `retryCfg`.
10. ✅ Добавлены unit-тесты для `url-state.js` (`tests/urlState.test.js`) и включены в `npm test`.

### 2026-05-12 (итерация: следующие 10 задач)
1. ✅ `report-form-admin`: вынесен read/write state helper в `public/admin-url-state.js`.
2. ✅ `report-form-admin.html`: подключен `admin-url-state.js` после `url-state.js`.
3. ✅ `report-form-admin.js`: `readStateFromUrl()` переведен на `AdminUrlState.read`.
4. ✅ `report-form-admin.js`: `writeStateToUrl()` переведен на `AdminUrlState.write`.
5. ✅ Добавлены unit-тесты для `admin-url-state.js` (`tests/adminUrlState.test.js`).
6. ✅ Добавлен smoke-тест для `report-form-admin` (наличие retry/banner/scripts).
7. ✅ Нормализованы Esc close handlers через общий helper `bindEscClose`.
8. ✅ Удален дублирующий глобальный `keydown` обработчик в admin-странице.
9. ✅ Сохранен и проверен отдельный retry-flow для `loadCfg` (`retryCfg`).
10. ✅ Обновлен roadmap прогресс текущей итерации.

### 2026-05-12 (итерация: 10 задач по другим модулям, без report-form)
1. ✅ `nrp.html`: убран inline-style у source badge (mobile/desktop).
2. ✅ `nrp.html`: убраны inline-style у select `nrpStatus` и `reason` (класс `nrp-input-compact`).
3. ✅ `nrp.html`: убраны inline-style у `reasonOther`, `reasonOtherDesktop`, `editReasonOther` через `is-hidden`.
4. ✅ `nrp.html`: убраны inline-style у mobile/desktop pagination (`nrp-pagination*`).
5. ✅ `nrp.html`: убраны inline-style у desktop header/card actions (`nrp-card-head`, `nrp-head-actions`, `nrp-h3-reset`).
6. ✅ `nrp.html`: убраны inline-style у `nrpFileDesktop`, `uploadPreviewDesktop`, `addBtnDesktop`.
7. ✅ `nrp.js`: переведён cursor style у category rows на CSS-класс `is-clickable`.
8. ✅ `nrp.js`: вынесена окраска user badge через `data-user-color` + `applyUserBadgeColors`.
9. ✅ `shared-menu.js`: убраны inline-style из logout/user/footer блоков через shared CSS-классы.
10. ✅ `nrp`: удалён inline `oninput` обработчик, подключены JS-listeners для desktop/mobile поиска + global `window.renderTablesDebounced`.

### 2026-05-12 (итерация: следующие 10 задач, без report-form-admin)
1. ✅ `nrp.js`: добавлен общий helper `setHidden(el, hidden)` для управления видимостью.
2. ✅ `nrp.js`: в `setUploadTab` убраны style.display переключения (`uploadCreateBtn/addBtnDesktop`).
3. ✅ `nrp.js`: `openUploadModal` переведён на class-based visibility (`is-hidden`).
4. ✅ `nrp.js`: `closeUploadModal` переведён на class-based visibility (`is-hidden`).
5. ✅ `nrp.js`: upload preview (`previewEl`) переведен с style.display на `setHidden`.
6. ✅ `nrp.js`: переключение поля «Другое» для причин переведено на `setHidden`.
7. ✅ `nrp.js`: open edit modal переведен на `setHidden` для form/overlay.
8. ✅ `nrp.js`: close edit modal переведен на `setHidden` для form/overlay.
9. ✅ `shared-menu.js`: top user bar переведен с `style.cssText` на CSS-класс `shared-user-topbar`.
10. ✅ `style.css`: добавлен reusable-класс `shared-user-topbar`.

### 2026-05-12 (итерация: следующие 10 задач)
1. ✅ `nrp.js`: `renderTablesDebounced` вынесен из tab-click блока в единый top-level init.
2. ✅ `nrp.js`: retry handler (`nrpRetryBtn`) вынесен из tab-click блока и навешивается один раз.
3. ✅ `nrp.js`: восстановление активной tab-кнопки после `readNrpStateFromUrl()` при старте.
4. ✅ `nrp.html`: добавлен `#nrpTableStatus` с `aria-live="polite"`.
5. ✅ `style.css`: добавлен class `nrp-table-status`.
6. ✅ `nrp.js`: добавлен helper `setTableStatus(text)`.
7. ✅ `nrp.js`: loading-state теперь синхронно обновляет `nrpTableStatus`.
8. ✅ `nrp.js`: empty-state теперь синхронно обновляет `nrpTableStatus`.
9. ✅ `nrp.js`: success-state показывает количество найденных записей в `nrpTableStatus`.
10. ✅ `nrp.js`: error-state выводит текст ошибки в `nrpTableStatus`.

### 2026-05-12 (итерация: следующие 10 задач)
1. ✅ `tasks`: mobile menu open переведен с `onclick` на `addEventListener`.
2. ✅ `tasks`: mobile sidebar close переведен с `onclick` на `addEventListener`.
3. ✅ `tasks`: mobile overlay close переведен с `onclick` на `addEventListener`.
4. ✅ `tasks`: mobile nav buttons (`slots/schedule/salary/nrp`) переведены на `addEventListener`.
5. ✅ `tasks`: row edit/delete actions в таблице переведены с `onclick` на `addEventListener`.
6. ✅ `tasks`: open/close modal и overlay click-close переведены на `addEventListener`.
7. ✅ `tasks`: `addCategory` и `addTask` handlers переведены на `addEventListener`.
8. ✅ `tasks`: `retryTasksBtn` и `resetTasksFiltersBtn` переведены на `addEventListener`.
9. ✅ `tasks`: `importTasksBtn` и `syncByCategoryBtn` переведены на `addEventListener`.
10. ✅ `tasks`: `exportFilteredCsvBtn` переведен на `addEventListener`.

### 2026-05-12 (итерация: следующие 10 задач)
1. ✅ `consumables`: open modal handler переведен с `onclick` на `addEventListener`.
2. ✅ `consumables`: close modal handler переведен с `onclick` на `addEventListener`.
3. ✅ `consumables`: export CSV handler переведен с `onclick` на `addEventListener`.
4. ✅ `consumables`: overlay close handler переведен с `onclick` на `addEventListener`.
5. ✅ `consumables`: save handler переведен с `onclick` на `addEventListener`.
6. ✅ `consumables`: row status change handler переведен с `onchange` на `addEventListener('change')`.
7. ✅ `consumables`: row edit handler переведен с `onclick` на `addEventListener`.
8. ✅ `consumables`: row delete handler переведен с `onclick` на `addEventListener`.
9. ✅ `consumables`: render empty-state теперь обновляет `data-table-status` понятным текстом.
10. ✅ `consumables`: render non-empty-state теперь показывает `Показано записей: N` в `data-table-status`.

### 2026-05-13 (итерация: следующие 10 задач)
1. ✅ `server.js`: публичная форма получила явный allowlist для `/report-form`, `/report-form.html`, `/report-form-api.js`, `/report-form.js` и `/style.css`, чтобы неавторизованные пользователи видели форму и списки.
2. ✅ `server.js`: сохранён публичный доступ к `/api/public/report-form/*` для загрузки ФИО/категорий и отправки обращений без сессии.
3. ✅ `report-form.html`: селекты ФИО и категорий переведены в loading-состояние до получения конфигурации.
4. ✅ `report-form.html`: добавлена кнопка retry для повторной загрузки справочников формы.
5. ✅ `report-form.html`: сообщение формы получило `role="status"` и `aria-live="polite"`.
6. ✅ `report-form.js`: загрузка списков вынесена в явные states (`loading`/`ready`/`fallback`) без inline `style.color`.
7. ✅ `report-form.js`: отправка формы переведена на общий `requestJsonWithFallback` для публичного submit endpoint.
8. ✅ `report-form.js`: inline `onsubmit` заменён на `addEventListener('submit', ...)`.
9. ✅ `style.css`: добавлены reusable классы статусов `rf-msg` (`is-error`/`is-loading`/`is-success`) и отступ retry-кнопки.
10. ✅ Добавлен `tests/reportFormPublic.smoke.test.js` и подключён в `npm test` для проверки публичных ассетов/справочников формы.

### 2026-05-13 (итерация: следующие 10 задач по compensations)
1. ✅ `compensations`: мобильная навигация переведена с inline `onclick` на `data-nav-to` + `addEventListener`.
2. ✅ `compensations`: кнопки мобильной навигации нормализованы стилем `button.mobile-nav-item` без потери общего внешнего вида.
3. ✅ `compensations`: модальное окно переведено со `style.display` на CSS-классы `.open`.
4. ✅ `compensations`: overlay модалки переведен со `style.display` на CSS-классы `.open`.
5. ✅ `compensations`: модалка получила `role="dialog"`, `aria-modal="true"` и связанный заголовок `compModalTitle`.
6. ✅ `compensations`: контейнер сообщений получил `role="status"` и `aria-live="polite"`.
7. ✅ `compensations`: добавлено закрытие модалки по `Esc`.
8. ✅ `compensations`: добавлен возврат фокуса на исходный элемент после закрытия модалки.
9. ✅ `compensations`: API-вызовы people/save/stats переведены с raw `fetch` на общий `AppApi`.
10. ✅ Добавлен `tests/compensationsFrontend.smoke.test.js` и подключён в `npm test`.

### 2026-05-13 (итерация: следующие 10 задач по heatmap)
1. ✅ `heatmap.html`: inline CSS блока перенесен в общий `style.css`.
2. ✅ `heatmap.html`: inline `style` в заголовке, toolbar и легенде заменены на CSS-классы.
3. ✅ `heatmap.html`: добавлен `retryHeatmapBtn` для повторной загрузки данных.
4. ✅ `heatmap.html`: статус карты получил `role="status"` и `aria-live="polite"`.
5. ✅ `heatmap.js`: обработчики `onchange` заменены на `addEventListener('change')`.
6. ✅ `heatmap.js`: обработчики `onclick` заменены на `addEventListener('click')`.
7. ✅ `heatmap.js`: добавлены helpers `setHidden`, `setStatus`, `setControlsDisabled` для единых UI-состояний.
8. ✅ `heatmap.js`: загрузка списка файлов вынесена в `loadFiles()` с empty/error/retry состояниями.
9. ✅ `heatmap.js`: render/save flow получил error handling и disabled-состояния контролов.
10. ✅ Добавлен `tests/heatmapFrontend.smoke.test.js` и подключён в `npm test`.

### 2026-05-13 (итерация: следующие 10 задач по red-list)
1. ✅ `red-list.html`: inline CSS блока перенесен в общий `style.css`.
2. ✅ `red-list.html`: inline `style` у select/footer/save button заменены на CSS-классы.
3. ✅ `red-list`: мобильная навигация переведена на semantic `button[data-go]` без inline handlers.
4. ✅ `red-list`: подключен общий `frontend-api.js`.
5. ✅ `red-list`: API-вызовы list/save/indicator/delete переведены с raw `fetch` на `AppApi`.
6. ✅ `red-list`: обработчики `.onclick/.onchange` заменены на `addEventListener`.
7. ✅ `red-list`: добавлены status + retry состояния для загрузки таблицы.
8. ✅ `red-list`: модалка получила `role="dialog"`, `aria-modal`, live status сообщений и закрытие по `Esc`.
9. ✅ `red-list`: добавлен возврат фокуса после закрытия модалки и empty-state таблицы.
10. ✅ Добавлен `tests/redListFrontend.smoke.test.js` и подключён в `npm test`.

### 2026-05-13 (итерация: следующие 10 задач по NRP modal UX/code-health)
1. ✅ `nrp.js`: `setHidden` синхронизирован с modal-state (`.open`) для `.nrp-drawer` и `.nrp-modal-overlay`.
2. ✅ `nrp.js`: добавлен helper `rememberNrpTrigger(event)` для сохранения элемента, открывшего модалку.
3. ✅ `nrp.js`: добавлен helper `restoreNrpTriggerFocus()` для возврата фокуса после закрытия модалок.
4. ✅ `nrp.js`: открытие upload modal (desktop/mobile кнопки `+`) теперь сохраняет trigger перед open-flow.
5. ✅ `nrp.js`: закрытие upload/edit модалок теперь восстанавливает фокус на исходный trigger.
6. ✅ `nrp.js`: добавлено закрытие upload/edit модалок по `Escape`.
7. ✅ `nrp.js`: refactor `attachActionHandlers` — массовая привязка через таблицу селектор/handler без дублирования блоков.
8. ✅ `nrp.js`: добавлены общие helpers `eventDisplay` / `eventFlag` и переведены row-action handlers.
9. ✅ `nrp.html`: модалки upload/edit получили `role="dialog"`, `aria-modal="true"` и `aria-labelledby`.
10. ✅ Добавлен `tests/nrpFrontend.smoke.test.js` и включён в `npm test` для регрессий по modal/open/handlers.

### 2026-05-13 (итерация: следующие 10 задач по NRP API/error-flow consistency)
1. ✅ `nrp.js`: добавлен helper `updateNrpRecord(displayNumber, payload)` для унификации PUT запросов.
2. ✅ `nrp.js`: `saveEditForm` переведен на `updateNrpRecord` вместо raw `fetch`.
3. ✅ `nrp.js`: `markImportant` переведен на `updateNrpRecord`.
4. ✅ `nrp.js`: `toggleCreateTracker` переведен на `updateNrpRecord`.
5. ✅ `nrp.js`: `toggleTrackerTask` переведен на `updateNrpRecord`.
6. ✅ `nrp.js`: `toggleObserve` переведен на `updateNrpRecord`.
7. ✅ `nrp.js`: `toggleArchive` переведен на `updateNrpRecord`.
8. ✅ `nrp.js`: `addManual` переведен с raw `fetch` на `AppApi.request`.
9. ✅ `nrp.js`: `deleteRow` переведен с raw `fetch` на `AppApi.request`.
10. ✅ `nrp.js`: добавлен `withNrpAction` и обработчики history/archive/delete теперь показывают пользовательский error-toast при сбоях API.

### 2026-05-13 (итерация: следующие 10 задач по NRP status/pagination UX)
1. ✅ `nrp.js`: добавлен helper `updateNrpPaginationInfo()` для синхронного обновления mobile/desktop page info.
2. ✅ `nrp.js`: `updateNrpPaginationInfo()` управляет disabled-state кнопок prev/next по границам страниц.
3. ✅ `nrp.js`: в `renderTables()` добавлено обновление `nrpTotalPages`/pagination info сразу после фильтрации.
4. ✅ `nrp.js`: в empty-state `renderTables()` добавлено явное обновление pagination info.
5. ✅ `nrp.js`: в success-state `renderTables()` добавлен текст статуса `Показано записей: N`.
6. ✅ `nrp.js`: в error-state `renderTables()` добавлен человекочитаемый статус ошибки с текстом исключения.
7. ✅ `nrp.js`: row-handler `important` переведен на `withNrpAction`.
8. ✅ `nrp.js`: row-handlers `create-tracker` / `tracker-task` / `observe` переведены на `withNrpAction`.
9. ✅ `nrp.js`: кнопки `addBtnMobile` / `addBtnDesktop` переведены на `withNrpAction`.
10. ✅ `nrp.js`: `saveEditBtn` handler переведен на `withNrpAction(saveEditForm)`, чтобы ошибки сохранения показывались пользователю.
