# Mobile fast-check runbook (pre-release)

Дата: 2026-05-26.

1. Открыть `/settings` на 360×800 как non-admin и убедиться, что виден только блок смены пароля.
2. Проверить `aria-live` сообщение `settingsAccessMessage`.
3. Открыть `/settings` как admin и проверить, что admin-блоки отображаются.
4. Проверить смену своего пароля (`/api/me/password`) и re-login flow.
5. Прогнать smoke-тесты:
   - `node tests/settingsFrontend.smoke.test.js`
   - `node tests/settingsAccessPolicy.test.js`
   - `node tests/settingsNonAdminGuard.test.js`
   - `node tests/settingsPasswordApi.contract.test.js`
6. Прогнать базовый mobile-polish:
   - `node tests/mobilePagesPolish.test.js`
   - `node tests/mobileDesignSystem.test.js`


Long-run update 2026-05-26: добавлены проверки CSRF/cookie flags и helper guards.
