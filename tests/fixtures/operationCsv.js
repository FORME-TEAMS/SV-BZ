const { FIELDS } = require('../../services/operationImportFormat');
function row(changes={}) { return { task_id:'task-1', contractor_id:'person-1',full_name:'Иван Тестов',task_type:'Выгрузка аппарата',utc_created_dttm:'2026-10-10T02:28:53.946437Z',utc_assigned_dttm:'2026-10-11T21:53:41.797051Z',last_status_dttm:'2026-10-11T21:54:53.333073Z',last_status_name:'Выполнена',region_code:'moscow',region_name:'Москва и Московская область',processed_fact:'7',to_process_plan:'7',priority:'negligible',station_id:'24769',location_name:'Кофе; "Гурме"\nЗал',...changes }; }
function csv(rows,delimiter=';') { const quote=value=>'"'+String(value??'').replace(/"/g,'""')+'"';return Buffer.from(FIELDS.map(quote).join(delimiter)+'\r\n'+rows.map(item=>FIELDS.map(field=>quote(item[field])).join(delimiter)).join('\r\n')); }

module.exports = { row, csv };
