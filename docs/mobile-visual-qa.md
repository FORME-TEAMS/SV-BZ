# Mobile Visual QA сценарии

## Schedule mobile manual QA

Цель: проверить /schedule.html на мобильных viewport и устойчивость интеракций.

Viewport matrix: 360×800, 390×844, 430×932, 768×1024.

Сценарии:
- Поиск (search) по сотруднику, фильтр по роль/зону.
- Обновление данных через refresh.
- Редактирование day-status edit.
- Редактирование workers edit.
- Проверка клавиши Esc и focus restore.
- Проверка aria-selected и aria-live.

API проверки:
- /api/bookings/source
- /api/bookings/schedule/range
- /api/bookings/schedule/workers
- /api/bookings/schedule/day-status
- Заголовок X-Request-Id

Дополнительно: проверить browser renderer после деплоя.
