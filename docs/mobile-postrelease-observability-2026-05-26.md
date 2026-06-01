# Mobile/Settings post-release observability checklist

Дата: 2026-05-26.

1. Проверять долю 4xx/5xx на `/api/me/password` и `/api/settings/*`.
2. Ловить всплески `csrf_origin_blocked` в audit/security логах.
3. Проверять наличие `x-request-id` в ошибках клиента.
4. Проверять мобильный UX `/schedule` на отсутствие horizontal overflow.
5. Проверять, что non-admin видит только персональные настройки.
