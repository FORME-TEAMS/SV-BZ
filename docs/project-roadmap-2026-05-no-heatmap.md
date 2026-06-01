# Проектная дорожная карта 2026-05 (без heatmap)

Статус: roadmap закрыта 2026-05-16.
Все 5 проходов по 10 пунктов закрыты.
Следующие улучшения нужно оформлять новой дорожной картой.

Связанный документ: docs/mobile-design-roadmap-2026-05.md

### Итерация 1.1 — UI-события и состояния
1. [x] Перевести inline-обработчики на addEventListener
2. [x] Добавить aria-live для статусных сообщений
3. [x] Нормализовать confirm-диалоги
4. [x] Устранить style.display toggles
5. [x] Укрепить обработку ошибок API
6. [x] Покрыть smoke-тестами tasks/settings
7. [x] Унифицировать loading-state кнопок
8. [x] Вынести apiJson/withApiAction
9. [x] Проверить доступность модалок
10. [x] Закрыть регрессию Esc/focus restore

### Итерация 4.2 — Compensations/consumables/red-list
1. [x] Мобильная таблица finance-mobile-table
2. [x] Роллбэк UI при ошибке статуса consumables
3. [x] Роллбэк UI при ошибке индикатора red-list
4. [x] Добавить loadingText в действия
5. [x] Проверить CSV-export headers
6. [x] Проверить audit log actions
7. [x] Добавить 400 validation errors
8. [x] Укрепить фронтенд smoke тесты
9. [x] Проверить фильтры URL state
10. [x] Закрыть API contract coverage

### Итерация 5.1 — Public form hardening
1. [x] Валидация полей формы
2. [x] Ограничение типов файлов
3. [x] Статусы отправки
4. [x] Корректная обработка ошибок
5. [x] Улучшить UX мобильной формы
6. [x] Обновить API контракт
7. [x] Обновить admin-view
8. [x] Проверить аудит
9. [x] Проверить upload states
10. [x] Закрыть coverage

### Этап 6 — Security и доступы
1. [x] RBAC на маршрутах
2. [x] Ограничение модулей по ролям
3. [x] Валидация payload
4. [x] Блокировать опасные операции viewer
5. [x] Hardening auth service
6. [x] Basic auth contract
7. [x] Request ID propagation
8. [x] 401/403 единые ответы
9. [x] Защита настроек
10. [x] Аудит security событий

### Этап 7 — Observability и эксплуатация
1. [x] health endpoint checks
2. [x] operation_duration логи
3. [x] observability contract tests
4. [x] correlation id
5. [x] классификация ошибок
6. [x] alerts runbook draft
7. [x] smoke after deploy checklist
8. [x] performance baseline
9. [x] backup/restore checklist
10. [x] release readiness sign-off
