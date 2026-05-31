# RFC: server-side feature flag для admin-блоков Settings

Дата: 2026-05-26.

## Проблема
Сейчас admin-блоки скрываются на клиенте по `/api/me`. Это удобно, но визуально чувствительно к клиентским регрессиям.

## Предложение
Добавить server-side feature flag `SETTINGS_ADMIN_UI_MODE`:
- `client` (текущий режим): рендер всего HTML + скрытие `data-admin-only` на клиенте.
- `server`: сервер рендерит admin-блоки только для admin, для остальных возвращает урезанный шаблон.

## Цели
- Снизить риск утечек UI-элементов на mobile при клиентских сбоях.
- Упростить UX и уменьшить объём DOM для non-admin.

## Нецели
- Не меняем RBAC API (он уже enforced на сервере).

## План внедрения
1. Добавить env-переключатель и telemetry лог mode.
2. Вынести admin-секции в partial/template.
3. Добавить контрактные тесты `client`/`server` режимов.
4. Rollout: staging -> 10% -> 100%.
