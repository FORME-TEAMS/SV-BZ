// The export uses M/D/YY HH:mm in Moscow time when no timezone is present.
const MOSCOW_OFFSET_MS = 3 * 3600000;
function parseVendingDateMs(value) {
  const text = String(value ?? '').trim();
  if (!text) return NaN;
  const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  const localIso = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (slash || localIso) {
    const year = slash ? Number(slash[3]) + (slash[3].length === 2 ? 2000 : 0) : Number(localIso[1]);
    const month = Number(slash ? slash[1] : localIso[2]);
    const day = Number(slash ? slash[2] : localIso[3]);
    const hour = Number((slash || localIso)[4]);
    const minute = Number((slash || localIso)[5]);
    const second = Number((slash || localIso)[6] || 0);
    const millis = slash ? 0 : Number((localIso[7] || '').padEnd(3, '0'));
    const utc = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millis));
    if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day
      || hour > 23 || minute > 59 || second > 59) return NaN;
    return utc.getTime() - MOSCOW_OFFSET_MS;
  }
  // ISO values with an explicit offset retain their timezone.
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) return NaN;
  return Date.parse(text);
}
function parseOfflineHours(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(String(value).trim().replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : null;
}
function currentDisconnectionMs(value) {
  try {
    const events = Array.isArray(value) ? value : JSON.parse(String(value || '[]'));
    if (!Array.isArray(events)) return NaN;
    const times = events.filter((item) => item?.disconnection_time && !item.connection_time)
      .map((item) => parseVendingDateMs(item.disconnection_time)).filter(Number.isFinite);
    return times.length ? Math.max(...times) : NaN;
  } catch (_) { return NaN; }
}
function offlineInfo(status, disconnections = '', now = new Date(), explicitSince = '', explicitHours = null) {
  const empty = { offlineSince: '', offlineHours: null, isOfflineOver24h: false };
  if (String(status || '').trim().toLowerCase() !== 'not_responding') return empty;
  const explicitMs = parseVendingDateMs(explicitSince);
  const sinceMs = Number.isFinite(explicitMs) ? explicitMs : currentDisconnectionMs(disconnections);
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (Number.isFinite(sinceMs)) {
    const offlineSince = new Date(sinceMs).toISOString();
    if (!Number.isFinite(nowMs) || sinceMs > nowMs) return { ...empty, offlineSince };
    const exactHours = (nowMs - sinceMs) / 3600000;
    return { offlineSince, offlineHours: Math.round(exactHours * 100) / 100, isOfflineOver24h: exactHours > 24 };
  }
  const hours = parseOfflineHours(explicitHours);
  return { ...empty, offlineHours: hours, isOfflineOver24h: hours !== null && hours > 24 };
}
function refreshOfflineRows(rows, now = new Date()) {
  for (const row of rows) Object.assign(row, offlineInfo(row.status, '', now, row.offlineSince, row.offlineHoursReported));
  return rows;
}
module.exports = { parseVendingDateMs, parseOfflineHours, offlineInfo, refreshOfflineRows };
