const crypto = require('crypto');
const { TextDecoder } = require('util');
const { parseCsvText, decodeCsvBuffer } = require('./csvService');
const FIELDS = ['contractor_id','full_name','last_status_dttm','last_status_name','location_id','location_name','park_id','priority','processed_fact','region_code','region_name','resolution','specialization_id','specialization_name','station_id','task_id','task_type','to_process_plan','utc_assigned_dttm','utc_created_dttm','vendor_id','workshift_id'];
const REQUIRED = ['task_id','full_name','task_type','utc_created_dttm','last_status_dttm','last_status_name','region_code','region_name'];
const fail = message => Object.assign(new Error(message), { status: 400, code: 'IMPORT_INVALID' });
function timestamp(value, field, required = false) {
  if (!value) { if (required) throw fail(`Не заполнено ${field}`); return null; }
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/);
  if (!match || !Number.isFinite(Date.parse(value)) || match[1] < '2000-01-01' || match[1] > '2100-12-31') throw fail(`Некорректная дата ${field}; нужен ISO 8601 с часовым поясом`);
  const iso = new Date(value).toISOString();
  if (new Date(match[1] + 'T00:00:00Z').toISOString().slice(0,10) !== match[1] || Number(match[2].slice(0,2)) > 23 || Number(match[2].slice(3,5)) > 59 || Number(match[2].slice(6)) > 59) throw fail(`Некорректная дата ${field}`);
  return iso.slice(0,19).replace('T',' ') + '.' + (match[3] || '').padEnd(6,'0').slice(0,6);
}
function numeric(value, field) {
  if (value === '') return null;
  const text = String(value).replace(',', '.');
  if (!/^\d+(?:\.\d{1,3})?$/.test(text) || Number(text) > 1e9) throw fail(`Некорректное число ${field}`);
  return Number(text);
}
function statusKind(value) {
  const text = String(value || '').trim().toLowerCase().replace(/ё/g,'е');
  if (['выполнена','выполнено','completed','done'].includes(text)) return 'completed';
  if (/^(прерван[ао]?|отменен[ао]?|aborted|cancelled|canceled)$/.test(text)) return 'aborted';
  return 'other';
}
function stationKey(value) { return String(value || '').trim().toLowerCase().replace(/\.0+$/, '').replace(/^0+(?=\d)/,''); }
function normalizeRow(source, resolveStation = () => null) {
  const row = Object.fromEntries(FIELDS.map(field => [field, String(source[field] || '').trim()]));
  for (const field of FIELDS) if (row[field].length > (field === 'resolution' ? 8000 : field.endsWith('_id') ? 128 : field === 'region_code' ? 128 : 255)) throw fail(`Слишком длинное значение ${field}`);
  for (const field of ['task_id','full_name','task_type','last_status_name']) if (!row[field]) throw fail(`Не заполнено ${field}`);
  if (!row.region_code && !row.region_name) throw fail('Не заполнен город (region_code / region_name)');
  if (!/^[\w-]{1,128}$/.test(row.task_id)) throw fail('Некорректный task_id');
  row.utc_created_dttm = timestamp(row.utc_created_dttm, 'utc_created_dttm', true);
  row.utc_assigned_dttm = timestamp(row.utc_assigned_dttm, 'utc_assigned_dttm');
  row.last_status_dttm = timestamp(row.last_status_dttm, 'last_status_dttm');
  row.status_kind = statusKind(row.last_status_name);
  if (row.status_kind === 'completed' && !row.last_status_dttm) throw fail('Для выполненной задачи нужна дата last_status_dttm');
  if (row.last_status_dttm && row.last_status_dttm < row.utc_created_dttm) throw fail('Последний статус раньше даты создания');
  row.completed_at = row.status_kind === 'completed' ? row.last_status_dttm : null;
  row.processed_fact = numeric(row.processed_fact, 'processed_fact'); row.to_process_plan = numeric(row.to_process_plan, 'to_process_plan');
  row.region_key = (row.region_code || row.region_name).normalize('NFKC').toLowerCase().replace(/ё/g,'е').trim();
  row.region_name = row.region_name || row.region_code;
  row.franchisee_id = resolveStation(row.station_id) || null;
  row.source_version = row.last_status_dttm || row.utc_created_dttm;
  row.row_hash = crypto.createHash('sha256').update(JSON.stringify(row)).digest('hex');
  return row;
}
function parseOperations(buffer, resolveStation, { maxRows = 100000 } = {}) {
  let text;
  if (buffer[0] === 0xff || buffer[0] === 0xfe || buffer.includes(0)) text = decodeCsvBuffer(buffer);
  else { try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch (_) { text = new TextDecoder('windows-1251').decode(buffer); } }
  // Bound records before the general parser allocates row arrays for an oversized export.
  let records = 0, quoted = false, content = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '"') { content = true; if (quoted && text[index+1] === '"') { index++; continue; } quoted = !quoted; }
    else if (!quoted && (char === '\r' || char === '\n')) {
      if (content && ++records > maxRows + 1) throw fail(`В одном файле допускается до ${maxRows} строк`);
      content = false; if (char === '\r' && text[index+1] === '\n') index++;
    } else if (char !== ' ' && char !== '\t') content = true;
  }
  if (content && ++records > maxRows + 1) throw fail(`В одном файле допускается до ${maxRows} строк`);
  let parsed; try { parsed = parseCsvText(text, { headers: false }); } catch (_) { throw fail('CSV содержит незакрытую кавычку или повреждённую строку'); }
  if (!parsed.rows.length) throw fail('Файл пуст');
  const headers = parsed.rows[0].values.map(value => value.replace(/^\uFEFF/,'').trim().toLowerCase());
  if (new Set(headers).size !== headers.length) throw fail('В файле повторяются заголовки столбцов');
  const missing = REQUIRED.filter(field => !headers.includes(field));
  if (missing.length) throw fail('Отсутствуют столбцы: ' + missing.join(', '));
  if (parsed.rows.length - 1 > maxRows) throw fail(`В одном файле допускается до ${maxRows} строк`);
  const rows = new Map(), errors = []; let invalid = 0, duplicates = 0;
  for (let index = 1; index < parsed.rows.length; index++) {
    const values = parsed.rows[index].values;
    try {
      if (values.length !== headers.length) throw fail(`Количество ячеек ${values.length} вместо ${headers.length}`);
      const source = Object.fromEntries(headers.map((header, column) => [header, values[column]]));
      const row = normalizeRow(source, resolveStation), previous = rows.get(row.task_id);
      if (previous) duplicates++;
      if (!previous || row.source_version >= previous.source_version) rows.set(row.task_id, row);
    } catch (error) { invalid++; if (errors.length < 20) errors.push({ row: index + 1, message: error.message }); }
  }
  if (invalid) throw Object.assign(fail(`Не удалось импортировать: ошибок в строках — ${invalid}. ` + errors.map(error => `Строка ${error.row}: ${error.message}`).join('; ')), { details: errors });
  if (!rows.size) throw fail('Нет строк с операциями');
  const periods = {};
  for (const [label, field] of [['created','utc_created_dttm'],['status','last_status_dttm'],['completed','completed_at']]) {
    const values = [...rows.values()].map(row=>row[field]).filter(Boolean).sort();
    const day = value=>new Date(Date.parse(value.replace(' ','T')+'Z')+10800000).toISOString().slice(0,10);
    if(values.length){ periods[label+'From']=day(values[0]); periods[label+'To']=day(values[values.length-1]); }
  }
  return { rows: [...rows.values()].sort((a,b) => a.task_id.localeCompare(b.task_id)), summary: { ...periods, sourceRows: parsed.rows.length - 1, uniqueRows: rows.size, duplicates, unmatchedStations: [...rows.values()].filter(row => !row.franchisee_id).length, ignoredColumns: headers.filter(header => !FIELDS.includes(header)) } };
}
module.exports = { FIELDS, REQUIRED, timestamp, statusKind, stationKey, normalizeRow, parseOperations, fail };
