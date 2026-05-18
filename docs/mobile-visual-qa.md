# Mobile Visual QA сценарии

Обновлено: 2026-05-16

Этот документ фиксирует ручные проверки для этапа Visual QA и релизной готовности. Его задача — дать проверяющему короткий, воспроизводимый сценарий без привязки к desktop-only подсказкам.

## Общие правила прогона

- Проверять каждый сценарий на мобильной ширине до перехода к desktop/tablet регрессиям.
- Для каждого дефекта записывать viewport, роль пользователя, URL, `X-Request-Id` из Network panel и короткое описание шага.
- Если в окружении есть Chromium/Playwright, прикладывать screenshot для первого прохода и для найденного дефекта; если renderer недоступен, указывать это в отчёте.
- После UI-heavy проверки запускать автоматический smoke/contract gate: `npm test`.

## Schedule mobile manual QA

### Предусловия

- Тестовый пользователь залогинен и имеет доступ к модулю расписания.
- Для admin-проверки доступна роль с правом редактировать исполнителей и статусы дней.
- В данных есть минимум две зоны, несколько исполнителей, рабочий день, выходной день и день без слотов.
- Network panel открыт, чтобы сверять статусы `/api/bookings/source`, `/api/bookings/schedule/range`, `/api/bookings/schedule/workers` и `/api/bookings/schedule/day-status`.

### Viewport baseline

- 360×800 — минимальная ширина: sticky actions, поиск и week rail не перекрывают карточки.
- 390×844 — iPhone-like baseline: выбранный день и today marker читаются в rail.
- 430×932 — крупный телефон: expanded performer card не создаёт горизонтальный page scroll.
- 768×1024 — tablet handoff: desktop table остаётся читаемой, mobile cards не ломают layout.

### Сценарий

1. Открыть `/schedule.html` на viewport `390×844` и дождаться загрузки; ожидание: видны sticky mobile actions, week rail, source status и список карточек исполнителей без desktop-only таблицы.
2. Нажать refresh в mobile controls; ожидание: повторный запрос к `/api/bookings/schedule/range`, loading state не перекрывает поиск, после ответа сохраняются выбранные роль и дата.
3. Изменить роль/зону в фильтре; ожидание: список исполнителей обновляется, URL state меняется через `replaceState`, week rail остаётся доступным для тапа одной рукой.
4. Ввести поиск по имени исполнителя; ожидание: карточки фильтруются без горизонтального scroll, пустой результат показывает mobile empty state с понятным текстом.
5. Нажать дату в week rail; ожидание: активный chip получает `aria-selected`, соответствующий день в карточке прокручивается в область видимости, today marker остаётся отличимым от selected state.
6. Раскрыть карточку исполнителя; ожидание: компактная сводка меняется на недельный список, слоты, off-day и empty-day состояния читаются на `360×800`.
7. Под admin-ролью открыть редактирование day-status; ожидание: кнопки статусов имеют touch target не меньше 44px, modal/overlay закрывается по backdrop и `Esc`, фокус возвращается к исходному контролу.
8. Сохранить day-status edit; ожидание: `PUT /api/bookings/schedule/day-status` возвращает успешный статус, карточка обновляется без полной потери scroll position, ошибка 403/500 показывает status/toast и не выглядит как успешное сохранение.
9. Изменить исполнителей через admin flow; ожидание: `POST /api/bookings/schedule/workers` не ломает текущую дату, permission denied показывает понятное сообщение без browser `alert`.
10. Повторить быстрый smoke на `360×800`, `430×932` и `768×1024`; ожидание: нет горизонтального page scroll, sticky controls не перекрывают последний слот, desktop table на tablet остаётся доступной.

### Evidence checklist

- Viewports пройдены: `360×800`, `390×844`, `430×932`, `768×1024`.
- Проверены действия: поиск, роль/зона, дата в week rail, refresh, day-status edit, workers edit.
- Проверены API statuses: success, 401/403 permission denied и 500/retry или искусственно смоделированная ошибка.
- Проверены accessibility details: `aria-selected` на date chip, `aria-live` для статуса, backdrop/`Esc` close, focus restore после modal close.
- Screenshot приложен или явно отмечено, что browser renderer недоступен в текущем окружении.
