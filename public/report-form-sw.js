'use strict';
const CACHE = 'report-form-shell-v1';
const ALLOWED = new Set(['/style.css', '/apiClient.js', '/report-form-compat.js', '/report-form-api.js', '/report-form-transfer.js', '/report-form.js', '/site-update.js']);
function validForm(html) { return /<form\b[^>]*\bid=["']rf["']/.test(html) && /\/report-form\.js(?:[?"'])/.test(html) && /\/report-form-api\.js(?:[?"'])/.test(html); }
async function saveShell(response) {
  if (!response.ok || !/text\/html/.test(response.headers.get('content-type') || '')) return;
  const html = await response.clone().text(), assets = [];
  if (!validForm(html)) throw new Error('incomplete form HTML');
  const pattern = /(?:src|href)=["']([^"']+)["']/g; let match;
  while ((match = pattern.exec(html))) {
    const url = new URL(match[1], self.location.origin);
    if (url.origin === self.location.origin && ALLOWED.has(url.pathname)) assets.push(url.href);
  }
  // Commit HTML only after every matching script/style has been fetched.
  const fetched = await Promise.all(assets.map(async url => { const result = await fetch(url, { cache: 'force-cache' }); const mime = result.headers.get('content-type') || ''; if (!result.ok || !(new URL(url).pathname.endsWith('.css') ? /text\/css/ : /javascript/).test(mime)) throw new Error('asset unavailable'); return [url, result]; }));
  const cache = await caches.open(CACHE);
  await Promise.all(fetched.map(([url, result]) => cache.put(url, result)));
  await cache.put('/report-form', response);
  const keep = new Set(assets.concat([new URL('/report-form', self.location.origin).href]));
  for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request);
}
self.addEventListener('install', event => { event.waitUntil(fetch('/report-form', { cache: 'no-cache' }).then(saveShell).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && ['/report-form', '/report-form.html'].includes(url.pathname)) {
    event.respondWith((async () => {
      const network = fetch(event.request);
      event.waitUntil(network.then(response => saveShell(response.clone())).catch(() => {}));
      const cached = await caches.match('/report-form');
      if (!cached) return network;
      let timer;
      try {
        const validNetwork = network.then(async response => response.ok && /text\/html/.test(response.headers.get('content-type') || '') && validForm(await response.clone().text()) ? response : null);
        const response = await Promise.race([validNetwork, new Promise(resolve => { timer = setTimeout(() => resolve(null), 4000); })]);
        return response && response.ok ? response : cached;
      } catch (_) { return cached; } finally { clearTimeout(timer); }
    })());
  } else if (ALLOWED.has(url.pathname)) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
  }
});
