const crypto = require('crypto');
const { BoundedRateMap } = require('./boundedRateMap');
const buckets = new BoundedRateMap();
function clientKey(req, res, next) {
  const cookies = String(req.headers.cookie || '').match(/(?:^|;\s*)report_form_client=([a-f0-9]{32})(?:;|$)/);
  const header = String(req.headers['x-report-client'] || '');
  req.reportClient = cookies ? cookies[1] : /^[a-f0-9]{32}$/.test(header) ? header : '';
  if (!cookies) res.cookie('report_form_client', req.reportClient || crypto.randomBytes(16).toString('hex'), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 86400000 });
  next();
}
function limit(kind, { perClient = 60, perIp = 1200, windowMs = 600000 } = {}) {
  return (req, res, next) => {
    const now = Date.now(), ip = req.ip || req.socket?.remoteAddress || 'unknown';
    for (const [key, max] of [[`${kind}:ip:${ip}`, perIp], [`${kind}:client:${req.reportClient || ip}`, req.reportClient ? perClient : Math.max(perClient, 120)]]) {
      let entry = buckets.get(key); if (!entry || entry.resetAt <= now) { entry = { count: 0, resetAt: now + windowMs }; buckets.set(key, entry); }
      if (++entry.count > max) return res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000))).status(429).json({ error: 'Слишком много запросов. Повторите позже.', retryAfter: Math.ceil((entry.resetAt - now) / 1000) });
    }
    next();
  };
}
module.exports = { clientKey, limit };
