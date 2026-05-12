# NRP maintenance quick notes

## Export
- `GET /api/nrp/download` without `tab` exports all records.
- `q` filters export by text query.

## Migration JSON -> MySQL
- Dry-run: `npm run migrate:nrp-json -- --dry-run`
- Real run: `npm run migrate:nrp-json`

## Tests
- Full: `npm test`
- NRP only: `npm run test:nrp`

- JSON dry-run: `npm run migrate:nrp-json:jsondry`

- NRP pagination API: `/api/nrp?page=1&size=100`

- Heatmap UI remembers last selected file and mode in browser localStorage.
