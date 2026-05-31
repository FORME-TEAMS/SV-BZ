# Settings/Mobile release checklist

Дата: 2026-05-26.

1. Non-admin открывает `/settings` без ошибок.
2. Видит только смену пароля + `settingsAccessMessage`.
3. Admin видит users/zones/salary/audit секции.
4. `/api/me/password`:
   - 401 без сессии,
   - 200 + `requireLogin` при успехе,
   - 400 на пустой payload.
5. `/api/settings/*` для non-admin возвращают 403.
6. На mobile schedule нет горизонтального выезда за края.
7. Галочки в правах на settings читаемы и удобны для тапа.
