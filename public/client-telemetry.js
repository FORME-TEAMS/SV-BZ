(function () {
  'use strict';
  if (!window.navigator || !navigator.sendBeacon) return;
  const path = window.location.pathname.split('/').filter(Boolean)[0] || 'other';
  const known = ['report-form', 'schedule', 'polygon-stats-map', 'report-form-admin', 'salary', 'heatmap'];
  const page = known.includes(path) ? path : 'other';
  const metrics = { js_errors: 0, resource_errors: 0, long_tasks: 0 }; let sent = false;
  window.addEventListener('error', event => { if (event.target && event.target !== window) metrics.resource_errors++; else metrics.js_errors++; }, true);
  window.addEventListener('unhandledrejection', () => { metrics.js_errors++; });
  try { new PerformanceObserver(list => { for (const entry of list.getEntries()) metrics.lcp_ms = Math.round(entry.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (_) {}
  try { new PerformanceObserver(list => { metrics.long_tasks += list.getEntries().length; }).observe({ type: 'longtask', buffered: true }); } catch (_) {}
  function send() {
    if (sent) return; sent = true;
    try { const navigation = performance.getEntriesByType('navigation')[0]; if (navigation?.loadEventEnd > 0) metrics.load_ms = Math.round(navigation.loadEventEnd - navigation.startTime);
      navigator.sendBeacon('/api/public/client-metrics', new Blob([JSON.stringify({ page, metrics })], { type: 'application/json' }));
    } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) send(); });
  window.addEventListener('pagehide', send);
})();
