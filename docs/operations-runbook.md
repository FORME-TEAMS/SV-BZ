# Operations runbook

## Mobile Backend/API gate

Проверить ключевые ручки:
- /api/bookings/schedule/range
- /api/bookings/schedule/workers
- /api/bookings/schedule/day-status
- /api/public/report-form/submit
- heatmap endpoints

Критерии: корректные 401/403/500, x-request-id, retry-after, и стабильный health/ready.
