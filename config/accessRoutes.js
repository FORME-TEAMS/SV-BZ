const PUBLIC_PAGE_ASSET_PATHS = new Set([
  '/vending-upload',
  '/vending-upload.html',
  '/vending-upload.js',
  '/report-form',
  '/report-form.html',
  '/report-form-api.js',
  '/report-form-transfer.js',
  '/report-form-sw.js',
  '/report-form-compat.js',
  '/apiClient.js',
  '/franchisees.js',
  '/report-form.js',
  '/polygon-stats-map',
  '/polygon-stats-map.html',
  '/polygon-stats-map.js',
  '/tasks-map',
  '/tasks-map.html',
  '/tasks-map.js',
  '/air-tasks-map',
  '/air-tasks-map.html',
  '/air-tasks-map.js',
  '/air-polygon-stats',
  '/air-polygon-stats.html',
  '/air-polygon-stats.js',
  '/style.css',
]);

const PUBLIC_API_PREFIXES = [
  '/api/public/vending',
  '/api/public/report-form',
];

const PUBLIC_API_PATHS = new Set([
  '/api/public/site-version',
  '/api/polygon-stats/public-map',
  '/api/polygon-stats/polygons',
  '/api/polygon-stats/marker-layers',
  '/api/tasks-map/tasks',
  '/api/air-tasks-map/tasks',
  '/api/air-tasks-map/polygons',
  '/api/air-polygon-stats/summary',
  '/api/air-polygon-stats/polygons',
]);

const ACTION_AUTH_BYPASS_PREFIXES = [
  '/public/vending',
  '/public/report-form',
  ...PUBLIC_API_PREFIXES,
];

const ACTION_AUTH_BYPASS_PATHS = new Set([
  '/login',
  '/logout',
  '/polygon-stats/public-map',
  '/polygon-stats/polygons',
  '/polygon-stats/marker-layers',
  '/tasks-map/tasks',
  '/air-tasks-map/tasks',
  '/air-tasks-map/polygons',
  '/air-polygon-stats/summary',
  '/air-polygon-stats/polygons',
  ...PUBLIC_API_PATHS,
]);

const MODULE_RULES = [
  { module: 'operationStats', prefixes: ['/api/operation-statistics'], paths: ['/operation-statistics', '/operation-statistics.html', '/operation-upload', '/operation-upload.html'] },
  { module: 'reportForms', prefixes: ['/uploads/report-form'] },
  { module: 'nrp', prefixes: ['/api/nrp'], paths: ['/nrp', '/nrp.html'] },
  {
    module: 'heatmap',
    prefixes: ['/api/heatmap', '/api/polygon-stats', '/api/polygon-machine-filter'],
    paths: [
      '/heatmap', '/heatmap.html',
      '/polygon-stats', '/polygon-stats.html',
      '/polygon-machine-filter', '/polygon-machine-filter.html',
    ],
  },
  {
    module: 'slots',
    prefixes: ['/api/bookings'],
    paths: ['/', '/index.html', '/schedule', '/schedule.html', '/supervisor-schedule', '/supervisor-schedule.html'],
  },
  { module: 'salary', prefixes: ['/api/salary'], paths: ['/salary', '/salary.html'] },
  { module: 'compensations', prefixes: ['/api/compensations'], paths: ['/compensations', '/compensations.html'] },
  { module: 'redList', prefixes: ['/api/red-list'], paths: ['/red-list', '/red-list.html'] },
  { module: 'reportForms', prefixes: ['/api/report-form'], paths: ['/report-form-admin', '/report-form-admin.html', '/report-form-statistics', '/report-form-statistics.html'] },
];

function normalizePathname(pathname = '') {
  return String(pathname || '').split('?')[0] || '/';
}

function startsWithAny(pathname, prefixes = []) {
  return prefixes.some((prefix) => pathname.startsWith(prefix));
}

function isPublicPageAsset(pathname) {
  const normalized = normalizePathname(pathname);
  return normalized.startsWith('/polygon-stats-map/') || PUBLIC_PAGE_ASSET_PATHS.has(normalized);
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

