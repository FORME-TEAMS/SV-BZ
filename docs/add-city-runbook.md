# Runbook: добавление нового города

## Когда использовать

Используйте этот runbook, когда в приложении появляется новый город и нужно безопасно открыть доступ пользователям, импортам и отчётам без утечки данных между городами.

## Шаги

1. Откройте Settings → «Полигоны по городам» и добавьте город через форму: название, код папки (`folderCode`) и алиасы.
2. Нажмите «Диагностика» в строке города и проверьте предупреждения по `/data/<city-code>/`, папке `polygons`, единому `vendings.csv`, history/monthly файлам.
3. Если диагностика сообщает, что нет GeoJSON, загрузите GeoJSON через форму «Загрузить GeoJSON» или добавьте полигон вручную в Settings.
4. Запустите `npm run validate:city-directory:json` и убедитесь, что нет duplicate keys, duplicate aliases и invalid resolutions.
5. Проверьте, что `normalizeCityName` приводит все ожидаемые варианты названия к одному отображаемому имени.
6. Подготовьте городские файлы и папки данных: `/data/<city-code>/`, полигоны, CSV-шаблоны и справочники модуля.
7. Назначьте город нужным пользователям в Settings через multi-select городов; проверьте chips активного `cityScope`.
8. Для администраторов решите, нужен ли глобальный доступ: пустой `cityScope` означает `Все города`.
9. Настройте report-form ФИО по новому городу и проверьте, что список не пустой или явно ожидается пустым.
10. Проверьте CSV-шаблоны: в городских модулях должна быть колонка `city`/`Город`/`Регион`.
11. Выполните import preview или тестовый upload и проверьте счётчики `filteredByCity`/`unknownCity`.
12. Проверьте основные разделы под пользователем нового города: report-form, heatmap, salary, NRP, polygon-stats и public map.
13. Проверьте негативный сценарий: пользователь Москвы не видит и не меняет записи нового города.
14. Проверьте CSV export/download: выгрузка должна содержать только доступные пользователю города и applied city scope.
15. Запустите `npm run audit:cities:json` и убедитесь, что новый город не создал `unknownCityRows`, пустые ФИО вне ожиданий или пользователей без city.
16. Запустите `npm run audit:report-form-cities:json` и сохраните dry-run отчёт до любых `--apply` операций.
17. Если город добавлен ошибочно, не запускайте `--apply`; используйте `docs/city-rollback-plan.md`.

## Минимальные проверки

```bash
npm run validate:city-directory:json
npm run audit:cities:json
npm run audit:report-form-cities:json
node tests/cityDirectory.test.js
node tests/cityDirectoryValidateCli.test.js
node tests/cityAuditReport.test.js
node tests/reportFormApi.contract.test.js
node tests/heatmapService.test.js
node tests/salaryCalculatorCityScope.test.js
node tests/nrpApi.contract.test.js
node tests/settingsCityManagementApi.contract.test.js
```

## Smoke-checks после добавления

- Settings diagnostics для города не показывает критичных предупреждений по GeoJSON/vendings.
- Header/sidebar/mobile menu показывают ожидаемый `cityScope` пользователя.
- Settings chips совпадают с выбранным multi-select городов.
- Report-form public config показывает ФИО только нового города при выборе нового города.
- Report-form admin city stats не показывает unexpected `unknownFioCities` или `missingCityRows`.
- CSV export содержит applied city scope/filter и не смешивает строки соседних городов.
- Polygon-stats показывает город в списке, public map не показывает NRP из базы и показывает только >24ч без NRP.
- `debugCity=1` в report-form submissions API показывает ожидаемые reason-счётчики.

## Rollback

- Остановите любые `--apply` операции и сохраните dry-run отчёты.
- Отключите ошибочный город в Settings, не удаляя его физически.
- Уберите новый город из назначений пользователей.
- Исправьте алиасы/folderCode только если папка города ещё пустая; если данные уже есть — создайте отдельный план миграции папки.
- Повторно прогоните `npm run validate:city-directory:json` и `npm run audit:cities:json`.
- Если были импортированы записи с неправильным городом, исправьте их отдельной миграцией/скриптом и приложите audit log.
- Следуйте подробному плану в `docs/city-rollback-plan.md`.
