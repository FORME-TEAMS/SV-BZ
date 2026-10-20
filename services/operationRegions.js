// Operation export codes are independent of the public report form city list.
const NAMES = new Map([
  ['moscow','Москва'], ['msk','Москва'], ['sochi','Сочи'], ['spb','Санкт-Петербург'],
  ['saint-petersburg','Санкт-Петербург'], ['saint_petersburg','Санкт-Петербург'],
  ['saintpetersburg','Санкт-Петербург'], ['st_petersburg','Санкт-Петербург']
]);
function regionCode(value) { return String(value || '').normalize('NFKC').trim().toLowerCase().replace(/ё/g,'е'); }
function regionName(code, name) { return NAMES.get(regionCode(code)) || String(name || '').trim() || regionCode(code); }
// Read codes directly, also for older imports whose derived region_key differs.
// Rows without a code retain their legacy key so imported history stays accessible.
const REGION_VALUE = "COALESCE(NULLIF(LOWER(TRIM(region_code)),''), region_key)";
const REGION_NAME = "COALESCE(MAX(CASE WHEN region_name REGEXP '[А-Яа-яЁё]' THEN NULLIF(TRIM(region_name),'') END), MAX(NULLIF(TRIM(region_name),'')))";
function cityRows(rows) { return rows.map(row=>({...row,name:regionName(row.value,row.name)})).sort((a,b)=>a.name.localeCompare(b.name,'ru')||a.value.localeCompare(b.value)); }
module.exports = { regionCode, regionName, REGION_VALUE, REGION_NAME, cityRows };
