const PUBLIC_PAGE_ASSET_PATHS = new Set([
  '/report-form',
  '/report-form.html',
  '/report-form-api.js',
  '/apiClient.js',
  '/report-form.js',
  '/location-booking',
  '/location-booking.html',
  '/location-booking.js',
  '/polygon-stats-map',
  '/polygon-stats-map.html',
  '/polygon-stats-map.js',
  '/style.css',
]);

const PUBLIC_API_PREFIXES = [
  '/api/public/report-form',
  '/api/public/location-bookings',
];

const PUBLIC_API_PATHS = new Set([
  '/api/polygon-stats/public-map',
  '/api/polygon-stats/polygons',
]);

const ACTION_AUTH_BYPASS_PREFIXES = [
  '/public/report-form',
  '/public/location-bookings',
  ...PUBLIC_API_PREFIXES,
];

const ACTION_AUTH_BYPASS_PATHS = new Set([
  '/login',
  '/logout',
  '/polygon-stats/public-map',
  '/polygon-stats/polygons',
  ...PUBLIC_API_PATHS,
]);

const MODULE_RULES = [
  { module: 'reportForms', prefixes: ['/uploads/report-form'] },
  { module: 'nrp', prefixes: ['/api/nrp'], paths: ['/nrp', '/nrp.html'] },
  {
    module: 'heatmap',
    prefixes: ['/api/heatmap', '/api/availability-map', '/api/polygon-stats', '/api/daily-check', '/api/polygon-machine-filter'],
    paths: [
      '/heatmap', '/heatmap.html',
      '/availability-map', '/availability-map.html',
      '/polygon-stats', '/polygon-stats.html',
      '/daily-check', '/daily-check.html',
      '/polygon-machine-filter', '/polygon-machine-filter.html',
    ],
  },
  {
    module: 'slots',
    prefixes: ['/api/bookings', '/api/location-bookings'],
    paths: ['/', '/index.html', '/schedule', '/schedule.html', '/location-booking-admin', '/location-booking-admin.html', '/supervisor-schedule', '/supervisor-schedule.html'],
  },
  { module: 'salary', prefixes: ['/api/salary'], paths: ['/salary', '/salary.html'] },
  { module: 'compensations', prefixes: ['/api/compensations'], paths: ['/compensations', '/compensations.html'] },
  { module: 'consumables', prefixes: ['/api/consumables'], paths: ['/consumables', '/consumables.html'] },
  { module: 'redList', prefixes: ['/api/red-list'], paths: ['/red-list', '/red-list.html'] },
  { module: 'reportForms', prefixes: ['/api/report-form'], paths: ['/report-form-admin', '/report-form-admin.html'] },
];

function normalizePathname(pathname = '') {
  return String(pathname || '').split('?')[0] || '/';
}

function startsWithAny(pathname, prefixes = []) {
  return prefixes.some((prefix) => pathname.startsWith(prefix));
}

function isPublicPageAsset(pathname) {
  return PUBLIC_PAGE_ASSET_PATHS.has(normalizePathname(pathname));
}

function isPublicApiPath(pathname) {
  const normalized = normalizePathname(pathname);
  return PUBLIC_API_PATHS.has(normalized) || startsWithAny(normalized, PUBLIC_API_PREFIXES);
}

function isActionAuthBypassPath(pathname) {
  const normalized = normalizePathname(pathname);
  return ACTION_AUTH_BYPASS_PATHS.has(normalized) || startsWithAny(normalized, ACTION_AUTH_BYPASS_PREFIXES);
}

function moduleForPath(pathname) {
  const normalized = normalizePathname(pathname);
  const rule = MODULE_RULES.find((item) => (item.paths || []).includes(normalized) || startsWithAny(normalized, item.prefixes || []));
  return rule?.module || '';
}

function requestPath(req) {
  return normalizePathname(`${req.baseUrl || ''}${req.path || ''}`);
}

function isPublicApiRequest(req) {
  return isPublicApiPath(requestPath(req));
}

module.exports = {
  PUBLIC_PAGE_ASSET_PATHS,
  PUBLIC_API_PREFIXES,
  PUBLIC_API_PATHS,
  MODULE_RULES,
  isPublicPageAsset,
  isPublicApiPath,
  isPublicApiRequest,
  isActionAuthBypassPath,
  moduleForPath,
  requestPath,
};
