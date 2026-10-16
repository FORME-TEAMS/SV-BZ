const { observeMetric, logStructured } = require('./observability');
const { BoundedRateMap } = require('./boundedRateMap');
const rates = new BoundedRateMap();
const pages = new Set(['report-form', 'schedule', 'polygon-stats-map', 'report-form-admin', 'salary', 'heatmap', 'other']);
const names = new Set(['load_ms', 'lcp_ms', 'long_tasks', 'js_errors', 'resource_errors']);
const totals = new Map();
function receive(req, res) {
  const key = req.ip || 'unknown', now = Date.now(); let rate = rates.get(key);
  if (!rate || rate.until <= now) { rate = { until: now + 60000, count: 0 }; rates.set(key, rate); }
  if (++rate.count > 120) return res.status(429).end();
  const body = req.body || {};
  if (!pages.has(body.page) || !body.metrics || typeof body.metrics !== 'object' || Array.isArray(body.metrics)) return res.status(400).end();
  for (const [name, value] of Object.entries(body.metrics)) {
    if (!names.has(name) || !Number.isFinite(value) || value < 0 || value > 3600000) continue;
    observeMetric('browser.' + body.page + '.' + name, value);
    const id = body.page + '.' + name, previous = totals.get(id) || { count: 0, sum: 0, since: now };
    if (now - previous.since > 300000) { previous.count = 0; previous.sum = 0; previous.since = now; }
    previous.count++; previous.sum += value; totals.set(id, previous);
    if (previous.count % 20 === 0 && ((name === 'load_ms' && previous.sum / previous.count > 10000) || (name === 'js_errors' && previous.sum > 5))) {
      logStructured('warn', 'browser_health_alert', { page: body.page, metric: name, samples: previous.count, average: Math.round(previous.sum / previous.count) });
    }
  }
  res.status(204).end();
}
function alerts() {
  const result = [];
  for (const [name, value] of totals) {
    if (Date.now() - value.since > 300000 || value.count < 20) continue;
    const average = value.sum / value.count;
    if ((name.endsWith('.load_ms') && average > 10000) || (name.endsWith('.js_errors') && average > 0.25)) result.push({ metric: name, samples: value.count, average: Math.round(average * 100) / 100 });
  }
  return result;
}
module.exports = { receive, alerts };
