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
