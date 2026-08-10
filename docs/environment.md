# Environment variables

Обновлено: 2026-05-16

## App/Auth

- `NODE_ENV` — режим запуска; в `production` обязателен `AUTH_SECRET`.
- `PORT` — порт HTTP/HTTPS сервера, по умолчанию `443`.
- `HOST` — bind host, по умолчанию `0.0.0.0`.
- `DOMAIN` — домен для логов старта и origin allowlist, по умолчанию `sv-bz.ru`.
- `AUTH_SECRET` — HMAC secret для cookie-сессий.
- `AUTH_TOKEN_TTL_MS` — TTL cookie-токена, по умолчанию 12 часов.
- `SECURE_COOKIES` — принудительно добавляет `Secure` к cookie, если `true`.
- `BASIC_AUTH_ENABLED` — включает Basic Auth для `/api/*`; чтобы отключить, установить `false`.
- `LOGIN_RATE_LIMIT_WINDOW_MS` — окно rate limit для логина, по умолчанию 15 минут.
- `LOGIN_RATE_LIMIT_MAX` — максимум неуспешных попыток логина в окне, по умолчанию `5`.
- `BOOTSTRAP_ADMIN_LOGIN` / `BOOTSTRAP_ADMIN_PASSWORD` — первичный admin для пустой БД.

## Database

- `DB_ENABLED` — если `false`, MySQL pool не создаётся.
- `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` — параметры MySQL.
- `MYSQL_CONNECTION_LIMIT` — размер пула, по умолчанию `10`.
- `ALLOW_JSON_FALLBACK` — включает JSON fallback только в `NODE_ENV=development`.

## Paths and env loading

- `WORKSHIFTS_DIR` — каталог источника workshifts, по умолчанию `data/` в корне проекта.
- `ENV_FILE` / `DOTENV_CONFIG_PATH` — явный путь к `.env`.
- `APP_ROOT` / `PROJECT_ROOT` — дополнительные корни для поиска `.env`.

# Telegram-уведомления об офлайн-аппаратах супервайзеров

На время тестирования проверка запускается каждые 5 минут. Она использует самый свежий `vendings*.csv`, выбирает аппараты со статусом `not_responding` более 24 часов внутри настроенных полигонов и исключает аппараты, уже заведённые в активной базе NRP.

Токен бота, ID группы, сопоставление полигонов и Telegram-тегов хранятся в `data/supervisor-offline-alerts.json`:

```json
{
  "telegram": {
    "botToken": "1234567890:AAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "chatId": "-1001234567890",
    "apiBaseUrl": "https://telegram-gateway.example.com",
    "timeoutMs": 15000
  },
  "scheduleIntervalMinutes": 5,
  "supervisors": [
    { "city": "Москва", "polygon": "Иващук.geojson", "mention": "@telegram_username" }
  ]
}
```

Поля `telegram.botToken` и `telegram.chatId` заполняются прямо в JSON — добавлять их в `.env` не требуется. Если сервер не может подключиться к `api.telegram.org`, в `telegram.apiBaseUrl` укажите HTTPS-адрес доверенного reverse proxy/gateway, который пересылает путь `/bot<token>/sendMessage` в Telegram Bot API. Не используйте публичные неизвестные прокси: токен бота передаётся в URL запроса. `telegram.timeoutMs` задаёт таймаут обращения к gateway.

Интервал тестовых уведомлений задаётся полем `scheduleIntervalMinutes`; сейчас установлено `5`. Если токен или ID группы оставлены пустыми, используются общие настройки Telegram для статистики полигонов. Путь к конфигурации меняется через `SUPERVISOR_OFFLINE_ALERTS_CONFIG_PATH`. Не добавляйте заполненный файл с реальным токеном в публичный репозиторий.
