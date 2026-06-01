# Security checklist

Обновлено: 2026-05-16

## Перед PR / деплоем

1. Mutating API routes (`POST`, `PUT`, `PATCH`, `DELETE`) должны проходить через `/api` middleware авторизации.
2. Cookie-сессии защищаются проверкой `Origin`/`Referer`; для внешних интеграций используйте Basic Auth только если он явно разрешён переменной `BASIC_AUTH_ENABLED`.
3. Новые страницы и API должны быть привязаны к модулю в `moduleForPath` и `config/modules.js`.
4. Экспорт CSV и download-действия должны проверять право `csvExport` и писать audit-событие.
5. Удаления должны проверять право `deleteRecords`.
6. Upload URLs нельзя публиковать как общедоступные: `/uploads/report-form/*` доступен только пользователям с модулем `reportForms`.
7. После смены пароля пользователь должен войти заново: активная cookie-сессия сбрасывается, а старые токены отклоняются по `session_version`.
8. Нельзя деактивировать последнего активного администратора или снять admin-права с самого себя.
9. CSP пока остаётся с legacy `unsafe-inline`; новые inline-скрипты и inline-handlers добавлять нельзя, чтобы перейти на nonce/hash без дополнительного долга.
10. Для permission denied / CSRF / upload access сценариев должен быть contract или smoke test.

## Basic Auth policy

- Basic Auth предназначен только для API-запросов к `/api/*`, обрабатывается API middleware и не используется для HTML-страниц.
- По умолчанию совместимость сохранена: `BASIC_AUTH_ENABLED` считается включённым, если значение не равно `false`.
- Чтобы отключить Basic Auth полностью, задайте `BASIC_AUTH_ENABLED=false` и используйте cookie-login для пользователей.
- При включённом Basic Auth всё равно действуют module permissions, `csvExport`, `deleteRecords` и запрет mutating-действий для ролей без права изменения данных; cookie page-auth не должен блокировать API Basic Auth до этого middleware.

## CSP migration notes

Текущий CSP содержит legacy `unsafe-inline` из-за исторических страниц. Новые изменения должны:

- выносить JavaScript в отдельные файлы;
- не добавлять `onclick=`/`style=` в HTML;
- не добавлять новые inline `<script>` без отдельного плана миграции;
- при следующем этапе заменить inline-остатки на external scripts и затем перейти на nonce/hash стратегию.
