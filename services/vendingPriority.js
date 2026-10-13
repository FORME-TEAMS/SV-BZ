const PRIORITIES = Object.freeze([
  { value: 'all', label: 'Все' },
  { value: 'high', label: 'Высокий' },
  { value: 'medium', label: 'Средний' },
  { value: 'low', label: 'Низкий' },
  { value: 'minor', label: 'Незначительный' }
]);
const aliases = new Map([
  ['high', 'high'], ['highest', 'high'], ['высокий', 'high'], ['высокая', 'high'],
  ['medium', 'medium'], ['normal', 'medium'], ['средний', 'medium'], ['средняя', 'medium'],
  ['low', 'low'], ['низкий', 'low'], ['низкая', 'low'],
  ['minor', 'minor'], ['insignificant', 'minor'], ['trivial', 'minor'], ['незначительный', 'minor'], ['незначительная', 'minor'],
  ['all', 'all'], ['все', 'all']
]);
function normalizePriority(value) {
  return aliases.get(String(value ?? '').trim().toLowerCase().replace(/ё/g, 'е')) || '';
}
function priorityLabel(value) {
  return PRIORITIES.find((item) => item.value === normalizePriority(value))?.label || 'Не указан';
}
function readPriorityFilter(value) {
  if (value === undefined || value === null || value === '') return 'all';
  const priority = normalizePriority(value);
  if (!priority) {
    const error = new Error('Некорректный приоритет');
    error.status = 400;
    throw error;
  }
  return priority;
}
function offlineThresholdHours(priority) {
  return ['high', 'medium'].includes(normalizePriority(priority)) ? 3 : 24;
}
function matchesPriority(item, priority) {
  return priority === 'all' || normalizePriority(item.priority) === priority;
}
function offlineDurationHours(item, now = Date.now()) {
  if (String(item.status || '').toLowerCase() !== 'not_responding') return null;
  const since = Date.parse(String(item.offlineSince || ''));
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (Number.isFinite(since)) return Number.isFinite(nowMs) && nowMs >= since ? (nowMs - since) / 3600000 : null;
  return typeof item.offlineHours === 'number' && Number.isFinite(item.offlineHours) && item.offlineHours >= 0 ? item.offlineHours : null;
}
function exceedsOfflineThreshold(item, priority, now = Date.now()) {
  const hours = offlineDurationHours(item, now);
  return hours !== null && hours > offlineThresholdHours(priority);
}
module.exports = { PRIORITIES, normalizePriority, priorityLabel, readPriorityFilter, offlineThresholdHours, matchesPriority, offlineDurationHours, exceedsOfflineThreshold };
