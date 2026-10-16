const crypto = require('crypto');
const { monitorEventLoopDelay } = require('perf_hooks');
const eventLoop = monitorEventLoopDelay({ resolution: 20 }); eventLoop.enable();
const loopWindow = setInterval(() => eventLoop.reset(), 30000); loopWindow.unref();
const durations = new Map();
function observeMetric(name, value) {
  if (!Number.isFinite(value)) return;
  if (!durations.has(name)) {
    if (durations.size >= 200) durations.delete(durations.keys().next().value);
    durations.set(name, { count: 0, samples: [] });
  }
  const item = durations.get(name); item.count++; item.samples.push(value);
  if (item.samples.length > 256) item.samples.shift();
}
function metricSnapshot() {
  const summary = {};
  for (const [name, item] of durations) {
    const sorted = [...item.samples].sort((a, b) => a - b);
    const percentile = p => Math.round(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] * 100) / 100;
    summary[name] = { count: item.count, window: sorted.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) };
  }
  return { durations: summary, eventLoopP95Ms: Number.isFinite(eventLoop.mean) ? eventLoop.percentile(95) / 1e6 : 0 };
}

const counters = {
  failedLogins: 0,
  loginRateLimited: 0,
  auditWriteFailures: 0,
  cityScopeDenied: 0,
  csvUnknownCityRows: 0,
  cityScopeDeniedByTarget: {},
};

function nowIso() {
  return new Date().toISOString();
}

function createRequestId() {
  return crypto.randomBytes(12).toString('hex');
}

function logStructured(level, message, fields = {}) {
  const payload = {
    ts: nowIso(),
    level,
    message,
    ...fields,
  };
  const line = JSON.stringify(payload);
  if (level === 'error') return console.error(line);
  if (level === 'warn') return console.warn(line);
  return console.log(line);
}

function sanitizeRequestId(value) {
  const normalized = String(value || '').trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(normalized)) return '';
  return normalized;
}

function requestIdMiddleware(req, res, next) {
  const incoming = sanitizeRequestId(req.headers['x-request-id']);
  req.requestId = incoming || createRequestId();
  res.setHeader('X-Request-Id', req.requestId);
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const route = req.baseUrl + (req.route?.path || '/unmatched');
    observeMetric('http.' + req.method + '.' + route, durationMs);
    observeMetric('http.response_bytes', Number(res.getHeader('content-length') || 0));
    logStructured(res.statusCode >= 500 ? 'error' : 'info', 'http_request', {
      requestId: req.requestId,
      method: req.method,
      path: String(req.originalUrl || req.url).split('?')[0].replace(/(\/public\/report-form\/uploads\/)[a-f0-9]{48}/g, '$1[upload]'),
      status: res.statusCode,
      durationMs: Math.round(durationMs),
      user: req.authUser?.login || '',
    });
  });
  next();
}

function incrementCounter(name) {
  if (!Object.prototype.hasOwnProperty.call(counters, name)) counters[name] = 0;
  counters[name] += 1;
  return counters[name];
}

function recordLoginFailure() {
  return incrementCounter('failedLogins');
}

function recordLoginRateLimited() {
  return incrementCounter('loginRateLimited');
}

function recordAuditWriteFailure() {
  return incrementCounter('auditWriteFailures');
}

function cityScopeDeniedKey(fields = {}) {
  const module = String(fields.module || 'unknown').trim() || 'unknown';
  const route = String(fields.route || 'unknown').trim() || 'unknown';
  const city = String(fields.city || 'unknown').trim() || 'unknown';
  return `${module}|${route}|${city}`;
}

function recordCityScopeDenied(fields = {}) {
  const total = incrementCounter('cityScopeDenied');
  let key = cityScopeDeniedKey(fields);
  if (!Object.prototype.hasOwnProperty.call(counters.cityScopeDeniedByTarget, key) && Object.keys(counters.cityScopeDeniedByTarget).length >= 200) key = 'other';
  counters.cityScopeDeniedByTarget[key] = (counters.cityScopeDeniedByTarget[key] || 0) + 1;
  logStructured('warn', 'city_scope_denied', {
    module: String(fields.module || 'unknown'),
    route: String(fields.route || 'unknown'),
    city: String(fields.city || 'unknown'),
    user: String(fields.user || ''),
    total,
  });
  return total;
}

function recordCsvUnknownCityRows(count = 1) {
  const value = Number(count);
  if (!Number.isFinite(value) || value <= 0) return counters.csvUnknownCityRows;
  counters.csvUnknownCityRows += value;
  return counters.csvUnknownCityRows;
}

function getObservabilitySnapshot() {
  return { ...counters, metrics: metricSnapshot(), queues: { background: require('./backgroundQueue').backgroundQueueStats(), photos: require('./reportPhotoService').photoQueueStats() }, vendingCache: require('./vendingsPreparedService').diagnostics() };
}

function recordOperationDuration(name, startedAt, fields = {}) {
  const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  observeMetric(name, durationMs);
  logStructured('info', 'operation_duration', {
    operation: name,
    durationMs: Math.round(durationMs),
    ...fields,
  });
  return durationMs;
}

async function timeAsyncOperation(name, fn, fields = {}) {
  const startedAt = process.hrtime.bigint();
  try {
    return await fn();
  } finally {
    recordOperationDuration(name, startedAt, fields);
  }
}

module.exports = {
  observeMetric,
  metricSnapshot,
  createRequestId,
  sanitizeRequestId,
  logStructured,
  requestIdMiddleware,
  recordLoginFailure,
  recordLoginRateLimited,
  recordAuditWriteFailure,
  recordCityScopeDenied,
  recordCsvUnknownCityRows,
  getObservabilitySnapshot,
  recordOperationDuration,
  timeAsyncOperation,
};
