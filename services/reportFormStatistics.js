const DAY = 86400000;
const MOSCOW_OFFSET = 3 * 3600000;
function dayNumber(value) { return Math.floor((Date.parse(value) + MOSCOW_OFFSET) / DAY); }
function dateKey(day) { return new Date(day * DAY).toISOString().slice(0, 10); }
function statisticsRange(from, to, now = Date.now()) {
  const today = dateKey(Math.floor((now + MOSCOW_OFFSET) / DAY));
  function valid(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value) throw Object.assign(new Error('Некорректная дата'), { status: 400 });
    return Math.floor(Date.parse(value + 'T00:00:00Z') / DAY);
  }
  const end = valid(to || today), start = from ? valid(from) : end - 29;
  if (end < start || end - start >= 366) throw Object.assign(new Error('Выберите период от 1 до 366 дней; начало не должно быть позже окончания.'), { status: 400 });
  return { from: dateKey(start), to: dateKey(end), start, end };
}
function buildStatistics(groups, range) {
  const totals = new Map(), points = new Map();
  for (const row of groups) {
    const day = Number(row.day), count = Number(row.count), category = String(row.category || '').trim() || 'Без категории';
    if (!Number.isInteger(day) || day < range.start || day > range.end || !Number.isSafeInteger(count) || count <= 0) continue;
    totals.set(category, (totals.get(category) || 0) + count);
    if (!points.has(day)) points.set(day, new Map());
    points.get(day).set(category, (points.get(day).get(category) || 0) + count);
  }
  const categories = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).map(([name, total]) => ({ name, total }));
  const days = Array.from({ length: range.end - range.start + 1 }, (_, index) => {
    const day = range.start + index, counts = categories.map(({ name }) => points.get(day)?.get(name) || 0);
    return { date: dateKey(day), counts, total: counts.reduce((sum, count) => sum + count, 0) };
  });
  return { from: range.from, to: range.to, timeZone: 'Europe/Moscow', total: categories.reduce((sum, row) => sum + row.total, 0), categories, days };
}
function statisticsFromRows(rows, range) {
  return buildStatistics(rows.map(row => ({ day: dayNumber(row.createdAt), category: row.category, count: 1 })), range);
}
module.exports = { statisticsRange, buildStatistics, statisticsFromRows };
