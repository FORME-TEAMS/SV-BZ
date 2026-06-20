const crypto = require('crypto');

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
    logStructured(res.statusCode >= 500 ? 'error' : 'info', 'http_request', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl || req.url,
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
  const key = cityScopeDeniedKey(fields);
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
  return { ...counters };
}

function recordOperationDuration(name, startedAt, fields = {}) {
  const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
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
