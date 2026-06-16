# Frontend API helper conventions

Обновлено: 2026-05-15

## Цель

Во всех новых и изменяемых frontend-файлах используем один предсказуемый слой для запросов и UI-состояний, чтобы не плодить разные форматы ошибок, timeout и loading-логику.

## Базовые правила

1. **Для JSON API используем `apiClient.json()`** из `public/apiClient.js`.
   - Он выставляет `Content-Type: application/json`.
   - Он сериализует `body`, если передан объект.
   - Он применяет timeout по умолчанию.
   - Он выбрасывает `Error` с сообщением backend-а при не-2xx ответе.
2. **Для страниц с кнопками действий используем `AppRuntime.withApiAction()`** из `public/ui-utils.js`.
   - Передаём `button`, чтобы получить disabled/loading state.
   - Передаём `loadingText`, чтобы aria-label описывал текущее действие.
   - Ошибки нормализуются через `AppRuntime.normalizeApiError()` и показываются через toast.
3. **Для GET-only legacy страниц допустим `AppApi.getJson()`**, если файл уже подключает `public/frontend-api.js` и страница ещё не переведена на `apiClient`.
4. **Не добавляем новые локальные `fetch()` wrappers** в изменяемые страницы.
   - Исключение: загрузка файлов через `FormData`, где `Content-Type` должен выставить браузер.
5. **Не смешиваем browser `alert/confirm` с AppUI**.
   - Для опасных действий используем `AppUI.confirmDanger()`.

## Рекомендуемый шаблон страницы

```html
<script src="/apiClient.js"></script>
<script src="/ui-utils.js"></script>
```

```js
async function saveEntity(button, payload) {
  return AppRuntime.withApiAction(
    () => AppRuntime.apiJson('/api/example', { method: 'POST', body: payload }),
    { button, loadingText: 'Сохраняем...', successMessage: 'Сохранено' }
  );
}
```

## Нормализация ошибок

`AppRuntime.normalizeApiError()` должен покрывать как минимум:

- `400` — ошибка валидации, пользователь может исправить ввод;
- `401` — требуется вход;
- `403` — недостаточно прав;
- `404` — объект не найден или уже удалён;
- `409` — конфликт данных, нужно обновить страницу/данные;
- `500` — серверная ошибка, повторить позже или передать в поддержку.

## Smoke-test ожидания

Для новых/изменяемых frontend-файлов smoke-тест должен проверять:

- подключение нужных helper scripts;
- наличие `addEventListener`/делегирования вместо `.onclick` и `onclick=`;
- loading-state для mutating buttons;
- отсутствие новых ad-hoc `fetch()` для JSON API;
- наличие empty/error/status текста, если меняется список или таблица.
