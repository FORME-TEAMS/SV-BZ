function normalizeStationKey(value = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(raw)) return raw;
  return raw.replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '') || raw;
}
module.exports = { normalizeStationKey };
