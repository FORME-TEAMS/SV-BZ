const { database } = require('./operationImportService');
const { regionCode, regionName, REGION_VALUE, REGION_NAME, cityRows } = require('./operationRegions');
const { statisticsRange } = require('./reportFormStatistics');
const { cityScopeForQuery } = require('./authService');
const COLUMNS = { created: 'utc_created_dttm', completed: 'completed_at', status: 'last_status_dttm' };
function utcBoundary(date, next = false) { return new Date(Date.parse(date + 'T00:00:00+03:00') + (next ? 86400000 : 0)).toISOString().slice(0,19).replace('T',' '); }
function taskTypeValues(value) {
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  if (values.length > 1000 || values.some(item=>typeof item !== 'string' || item.length > 255)) throw Object.assign(new Error('Некорректный список типов задач'),{status:400});
  return [...new Set(values.map(item=>item.trim()).filter(Boolean))];
}
function filtersFor(query = {}, user) {
  const range = statisticsRange(String(query.from || ''), String(query.to || ''));
  const dateBasis = String(query.dateBasis || 'status');
  if (!Object.prototype.hasOwnProperty.call(COLUMNS,dateBasis)) throw Object.assign(new Error('Неизвестная дата статистики'), { status: 400 });
  const taskTypes = taskTypeValues(query.taskType);
  const filters = { taskTypes, ...range, dateBasis, city: regionCode(query.city), fio: String(query.fio || '').trim(), taskType: taskTypes.length === 1 ? taskTypes[0] : '', status: String(query.status || '').trim(), priority: String(query.priority || '').trim() };
  if (Object.values(filters).some(value => typeof value === 'string' && value.length > 255)) throw Object.assign(new Error('Слишком длинный фильтр'), { status: 400 });
  if (filters.status && !['completed','aborted','other'].includes(filters.status)) throw Object.assign(new Error('Неизвестный статус'), { status: 400 });
  const page = Math.floor(Number(query.page) || 1), pageSize = Math.floor(Number(query.pageSize) || 50);
  if (page < 1 || page > 100000 || pageSize < 1 || pageSize > 100) throw Object.assign(new Error('Некорректная страница'), { status: 400 });
  return { ...filters, page, pageSize, scope: cityScopeForQuery(user) };
}
function scopeWhere(scope) { return scope.length ? { where: ['franchisee_id IN (?)'], params: [scope] } : { where: [], params: [] }; }
function queryWhere(filters) {
  const { where, params } = scopeWhere(filters.scope);
  const column = COLUMNS[filters.dateBasis];
  where.push(`${column} >= ?`, `${column} < ?`); params.push(utcBoundary(filters.from), utcBoundary(filters.to, true));
  for (const [property, field] of [['city',REGION_VALUE],['status','status_kind'],['priority','priority']]) if (filters[property]) { where.push(`${field} = ?`); params.push(filters[property]); }
  if (filters.taskTypes.length) { where.push('task_type IN (?)'); params.push(filters.taskTypes); }
  if (filters.fio) { where.push("full_name LIKE ? ESCAPE '='"); params.push('%' + filters.fio.replace(/[=%_]/g, char => '=' + char) + '%'); }
  return { sql: 'WHERE ' + where.join(' AND '), params, column };
}
function numericRows(rows) {
  return rows.map(row => Object.fromEntries(Object.entries(row).map(([key,value]) => [key, ['total','completed','aborted','other','employees','fact','plan','averageHours','unmatched'].includes(key) ? Number(value || 0) : value])));
}
const COUNTS = "COUNT(*) AS total, SUM(status_kind = 'completed') AS completed, SUM(status_kind = 'aborted') AS aborted, SUM(status_kind = 'other') AS other, COALESCE(SUM(processed_fact),0) AS fact, COALESCE(SUM(to_process_plan),0) AS plan";
const ISO_COLUMNS = ['last_status_dttm','utc_assigned_dttm','utc_created_dttm','completed_at'];
function normalizeItem(row) {
  for (const column of ISO_COLUMNS) if (row[column]) row[column] = row[column] instanceof Date ? row[column].toISOString() : /Z$/.test(row[column]) ? row[column] : String(row[column]).replace(' ', 'T') + 'Z';
  for (const column of ['processed_fact','to_process_plan']) if (row[column] !== null) row[column] = Number(row[column]);
  row.region_display_name = regionName(row.region_code, row.region_name);
  return row;
}
async function options(user) {
  const pool = await database(), { where, params } = scopeWhere(cityScopeForQuery(user)), clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [cities] = await pool.query(`SELECT ${REGION_VALUE} AS value, ${REGION_NAME} AS name, COUNT(*) AS total FROM operation_tasks ${clause} GROUP BY value ORDER BY name`, params);
  const [types] = await pool.query(`SELECT DISTINCT task_type AS value FROM operation_tasks ${clause} ORDER BY task_type LIMIT 1000`, params);
  const [priorities] = await pool.query(`SELECT DISTINCT priority AS value FROM operation_tasks ${clause} ORDER BY priority LIMIT 100`, params);
  return { cities: cityRows(cities), types, priorities };
}
async function statistics(query, user) {
  const filters = filtersFor(query, user), { sql, params, column } = queryWhere(filters), pool = await database(), connection = await pool.getConnection();
  try {
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    const [[summary]] = await connection.query(`SELECT ${COUNTS}, COUNT(DISTINCT COALESCE(NULLIF(contractor_id,''),full_name)) AS employees,
      AVG(CASE WHEN completed_at >= utc_created_dttm THEN TIMESTAMPDIFF(SECOND, utc_created_dttm, completed_at)/3600 END) AS averageHours,
      SUM(franchisee_id IS NULL) AS unmatched FROM operation_tasks ${sql}`, params);
    const [byType] = await connection.query(`SELECT task_type AS name, ${COUNTS} FROM operation_tasks ${sql} GROUP BY task_type ORDER BY total DESC, name`, params);
    const [dailyRows] = await connection.query(`SELECT DATE_FORMAT(DATE_ADD(${column}, INTERVAL 3 HOUR),'%Y-%m-%d') AS day, task_type AS name, ${COUNTS} FROM operation_tasks ${sql} GROUP BY day, task_type ORDER BY day`, params);
    const [byCity] = await connection.query(`SELECT ${REGION_VALUE} AS value, ${REGION_NAME} AS name, ${COUNTS} FROM operation_tasks ${sql} GROUP BY value ORDER BY total DESC, name`, params);
    const [byEmployee] = await connection.query(`SELECT contractor_id AS contractorId, full_name AS name, ${COUNTS}, AVG(CASE WHEN completed_at >= utc_created_dttm THEN TIMESTAMPDIFF(SECOND, utc_created_dttm, completed_at)/3600 END) AS averageHours
      FROM operation_tasks ${sql} GROUP BY contractor_id, full_name ORDER BY total DESC, name LIMIT 1000`, params);
    const [items] = await connection.query(`SELECT ${[...require('./operationImportFormat').FIELDS, 'completed_at'].map(field => ISO_COLUMNS.includes(field) ? `DATE_FORMAT(${field},'%Y-%m-%dT%H:%i:%s.%fZ') AS ${field}` : field).join(',')}, status_kind, franchisee_id
      FROM operation_tasks ${sql} ORDER BY ${column} DESC, task_id LIMIT ? OFFSET ?`, [...params, filters.pageSize, (filters.page - 1) * filters.pageSize]);
    const [[importInfo]] = await connection.query("SELECT DATE_FORMAT(finished_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS finished_at FROM operation_imports WHERE state = 'done' ORDER BY finished_at DESC LIMIT 1");
    await connection.commit();
    const types = numericRows(byType), byDay = new Map();
    for (const row of numericRows(dailyRows)) { if (!byDay.has(row.day)) byDay.set(row.day, new Map()); byDay.get(row.day).set(row.name, row); }
    const days = Array.from({ length: filters.end - filters.start + 1 }, (_, index) => {
      const date = new Date((filters.start + index) * 86400000).toISOString().slice(0,10), values = byDay.get(date);
      return { date, counts: types.map(type => values?.get(type.name)?.total || 0), completed: [...(values?.values() || [])].reduce((sum,row) => sum + row.completed,0), aborted: [...(values?.values() || [])].reduce((sum,row) => sum + row.aborted,0) };
    });
    return { filters: { ...filters, scope: undefined, start: undefined, end: undefined }, summary: numericRows([summary])[0], byType: types, days, byCity: cityRows(numericRows(byCity)).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'ru')), byEmployee: numericRows(byEmployee), employeeLimit: 1000, items: items.map(normalizeItem), lastImport: importInfo || null, timeZone: 'Europe/Moscow' };
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
  finally { connection.release(); }
}
module.exports = { COLUMNS, filtersFor, queryWhere, utcBoundary, normalizeItem, statistics, options };
