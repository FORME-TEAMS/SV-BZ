require('./services/env');
const express = require('express');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const routes = require('./routes');
const { initDb, hasConfig } = require('./services/db');
const { logAudit } = require('./services/auditService');
const { prewarmPolygonStatsVendingsCache, recordPolygonStatsMonthlyAverageAsync, recordPolygonStatsSnapshotAsync } = require('./services/polygonStatsService');
const { listCities } = require('./services/cityDirectory');
const { vendingsSourceDir } = require('./services/vendingsFileService');
const { requestIdMiddleware, recordLoginFailure: recordFailedLoginMetric, recordLoginRateLimited } = require('./services/observability');
const { sendHealth, sendReady } = require('./services/healthService');
const { findActiveUser, verifyCredentials, seedAuthUsersFromConfig, changeOwnPassword, canManageUsers, canMutateData, canAccessModule, canExportCsv, canDeleteRecords } = require('./services/authService');
const { isPublicPageAsset, isPublicApiPath, isActionAuthBypassPath, moduleForPath } = require('./config/accessRoutes');

const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY.split(',').map(value => value.trim()).filter(Boolean));
// Compress text/JSON responses across all routes, including authenticated pages.
app.use(require('compression')({ threshold: 1024 }));
app.use((req, res, next) => { const status = res.status.bind(res); res.status = code => { if (code === 503) res.set('Retry-After', '5'); return status(code); }; next(); });
const PORT = parseInt(process.env.PORT || '443', 10);
const DOMAIN = process.env.DOMAIN || 'sv-bz.ru';
const HOST = process.env.HOST || '0.0.0.0';
const AUTH_COOKIE = 'app_auth';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const AUTH_SECRET = process.env.AUTH_SECRET || (IS_PRODUCTION ? '' : 'money-app-auth-secret');
const AUTH_TOKEN_TTL_MS = Number(process.env.AUTH_TOKEN_TTL_MS || 12 * 60 * 60 * 1000);
const LOGIN_RATE_LIMIT_WINDOW_MS = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);
const LOGIN_RATE_LIMIT_MAX = Number(process.env.LOGIN_RATE_LIMIT_MAX || 5);
const SECURE_COOKIES = IS_PRODUCTION || process.env.SECURE_COOKIES === 'true';
const BASIC_AUTH_ENABLED = process.env.BASIC_AUTH_ENABLED !== 'false';
const loginAttempts = new (require('./services/boundedRateMap').BoundedRateMap)();

const MAX_SAFE_TIMEOUT_MS = 0x7fffffff;

function setManagedTimeout(targetApp, timerKey, callback, delayMs) {
    const totalDelay = Math.max(1, Number(delayMs) || 1);
    const scheduleChunk = (remainingMs) => {
        const chunkDelay = Math.min(remainingMs, MAX_SAFE_TIMEOUT_MS);
        const timeout = setTimeout(() => {
            if (remainingMs > MAX_SAFE_TIMEOUT_MS) {
                scheduleChunk(remainingMs - MAX_SAFE_TIMEOUT_MS);
                return;
            }
            callback();
        }, chunkDelay);
        if (typeof timeout.unref === 'function') timeout.unref();
        targetApp.locals[timerKey] = timeout;
        return timeout;
    };
    return scheduleChunk(totalDelay);
}

if (!AUTH_SECRET) {
    throw new Error('AUTH_SECRET is required in production');
}





function signAuth(user) {
    const login = typeof user === 'string' ? user : user?.login;
    const sessionVersion = typeof user === 'string' ? 1 : Number(user?.sessionVersion || 1);
    const payload = Buffer.from(JSON.stringify({ login, ts: Date.now(), sv: sessionVersion })).toString('base64url');
    const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
    return `${payload}.${sig}`;
}

async function verifyAuthToken(token) {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
        const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!parsed.ts || Date.now() - Number(parsed.ts) > AUTH_TOKEN_TTL_MS) return null;
        const user = await findActiveUser(parsed.login);
        if (!user) return null;
        if (parsed.sv && Number(parsed.sv) !== Number(user.sessionVersion || 1)) return null;
        return user;
    } catch (e) {
        return null;
    }
}

function parseCookies(req) {
    const header = req.headers.cookie || '';
    return Object.fromEntries(header.split(';').filter(Boolean).map(v => {
        const idx = v.indexOf('=');
        return [v.slice(0, idx).trim(), decodeURIComponent(v.slice(idx + 1))];
    }));
}


function getClientIp(req) {
    return String(req.ip || req.socket?.remoteAddress || '')
        .split(',')[0]
        .trim() || 'unknown';
}

function loginAttemptKey(req, login) {
    return `${getClientIp(req)}:${String(login || '').trim().toLowerCase()}`;
}

function isLoginRateLimited(req, login) {
    const key = loginAttemptKey(req, login);
    const now = Date.now();
    const attempt = loginAttempts.get(key);
    if (!attempt || now > attempt.resetAt) return false;
    return attempt.count >= LOGIN_RATE_LIMIT_MAX;
}

function recordLoginFailure(req, login) {
    const key = loginAttemptKey(req, login);
    const now = Date.now();
    const current = loginAttempts.get(key);
    if (!current || now > current.resetAt) {
        loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_RATE_LIMIT_WINDOW_MS });
        return;
    }
    current.count += 1;
}

function clearLoginFailures(req, login) {
    loginAttempts.delete(loginAttemptKey(req, login));
}

function buildAuthCookie(value, extra = '') {
    const secure = SECURE_COOKIES ? '; Secure' : '';
    return `${AUTH_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax${secure}${extra}`;
}

function securityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://api-maps.yandex.ru https://*.api-maps.yandex.ru https://suggest-maps.yandex.ru https://*.maps.yandex.net https://yandex.ru https://yastatic.net",
        "style-src 'self' 'unsafe-inline' blob: https://api-maps.yandex.ru https://*.api-maps.yandex.ru https://yastatic.net https://fleet.yandex.ru",
        "font-src 'self' https://yastatic.net https://fleet.yandex.ru data:",
        "img-src 'self' https://api-maps.yandex.ru https://*.api-maps.yandex.ru https://yandex.ru https://yastatic.net https://*.maps.yandex.net data:",
        "connect-src 'self' https://api-maps.yandex.ru https://*.api-maps.yandex.ru https://suggest-maps.yandex.ru https://search-maps.yandex.ru https://*.maps.yandex.net https://yandex.ru https://api.routing.yandex.net",
        "worker-src 'self' data: https://api-maps.yandex.ru https://*.api-maps.yandex.ru https://yastatic.net",
        "frame-src 'self' https://api-maps.yandex.ru",
        "child-src 'self' https://api-maps.yandex.ru",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self'"
    ].join('; '));
    next();
}

async function getSessionUser(req) {
    const cookies = parseCookies(req);
    return await verifyAuthToken(cookies[AUTH_COOKIE]);
}

function setRequestUser(req, user) {
    if (user) req.authUser = user;
    return user;
}

async function hasSessionAuth(req) {
    return Boolean(setRequestUser(req, await getSessionUser(req)));
}



function isCsvExportPath(pathname) {
    return /download|export/.test(pathname) || pathname.endsWith('.csv');
}

function isTrustedRequestOrigin(req) {
    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const expectedHost = req.headers.host;
    const allowed = new Set([
        `http://${expectedHost}`,
        `https://${expectedHost}`,
        `https://${DOMAIN}`,
        `https://${DOMAIN}:${PORT}`,
        `http://${DOMAIN}`,
        `http://${DOMAIN}:${PORT}`
    ]);
    const value = origin || referer;
    if (!value) return true;
    try {
        const parsed = new URL(value);
        return allowed.has(`${parsed.protocol}//${parsed.host}`);
    } catch (e) {
        return false;
    }
}

function sendAccessDenied(req, res, message, status = 403) {
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
    return res.status(status).send(message);
}

async function requirePageAuth(req, res, next) {
    const openPaths = ['/login', '/api/login'];
    if (isPublicApiPath(req.path)) return next();
    if (openPaths.includes(req.path) || isPublicPageAsset(req.path)) return next();
    if (/^\/[a-zA-Z0-9_-]+\.(?:js|css)$/.test(req.path)) return next();
    if (req.path.startsWith('/api/')) return next();
    try {
        const user = await getSessionUser(req);
        if (setRequestUser(req, user)) {
            if (req.path.startsWith('/uploads/')) return next();
            const moduleName = moduleForPath(req.path);
            if (moduleName && !canAccessModule(user, moduleName)) {
                return sendAccessDenied(req, res, 'Нет доступа к разделу');
            }
            return next();
        }
    } catch (error) {
        console.error('Auth check failed:', error.message);
    }
    if (req.path.startsWith('/api/')) {
        return res.status(401).json({ error: 'Требуется авторизация' });
    }
    return res.redirect('/login');
}

async function getValidBasicAuthUser(req) {
    const header = req.headers.authorization || '';
    if (!BASIC_AUTH_ENABLED || !String(req.originalUrl || req.url || '').startsWith('/api/')) return null;
    if (!header.startsWith('Basic ')) return null;

    const encoded = header.slice(6);
    let decoded = '';
    try {
        decoded = Buffer.from(encoded, 'base64').toString('utf8');
    } catch (e) {
        return null;
    }

    const separatorIndex = decoded.indexOf(':');
    const login = separatorIndex >= 0 ? decoded.slice(0, separatorIndex) : '';
    const password = separatorIndex >= 0 ? decoded.slice(separatorIndex + 1) : '';
    return await verifyCredentials(login, password);
}

async function requireAuthForActions(req, res, next) {
    if (isActionAuthBypassPath(req.path)) return next();
    const isReadOnlyMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';

    try {
        const sessionUser = await getSessionUser(req);
        const user = sessionUser || await getValidBasicAuthUser(req);
        if (!setRequestUser(req, user)) {
            return res.status(401).json({ error: 'Требуется авторизация для изменения данных' });
        }
        if (sessionUser && !isReadOnlyMethod && !isTrustedRequestOrigin(req)) {
            await logAudit({ entityType: 'security', entityId: 'csrf', action: 'csrf_origin_blocked', createdBy: sessionUser.login, after: { path: req.path, origin: req.headers.origin || '', referer: req.headers.referer || '' } });
            return res.status(403).json({ error: 'Запрос отклонён защитой CSRF' });
        }
        if (req.path === '/me/password') return next();
        const moduleName = moduleForPath(req.path);
        if (moduleName && !canAccessModule(user, moduleName)) {
            return res.status(403).json({ error: 'Нет доступа к разделу' });
        }
        if (isCsvExportPath(req.path) && !canExportCsv(user)) {
            return res.status(403).json({ error: 'Нет права выгрузки CSV' });
        }
        if (isReadOnlyMethod && !isCsvExportPath(req.path)) return next();
        if (req.method === 'DELETE' && !canDeleteRecords(user)) {
            return res.status(403).json({ error: 'Нет права удаления записей' });
        }
        if (req.method === 'DELETE') return next();
        if (!canMutateData(user)) {
            return res.status(403).json({ error: 'Недостаточно прав для изменения данных' });
        }
        return next();
    } catch (error) {
        console.error('Auth check failed:', error.message);
    }

    return res.status(401).json({ error: 'Требуется авторизация для изменения данных' });
}

function requireUploadAccess(req, res, next) {
    const moduleName = moduleForPath(`${req.baseUrl || ''}${req.path}`);
    if (moduleName && !canAccessModule(req.authUser, moduleName)) {
        return sendAccessDenied(req, res, 'Нет доступа к файлу');
    }
    return next();
}

async function requireAdminPage(req, res, next) {
    try {
        if (canManageUsers(req.authUser || await getSessionUser(req))) return next();
    } catch (error) {
        console.error('Admin page check failed:', error.message);
    }
    return sendAccessDenied(req, res, 'Недостаточно прав: нужны права администратора');
}

// Настройка путей
app.locals.csvPath = path.join(__dirname, 'data', 'bookings.csv');
app.locals.workshiftsDir = process.env.WORKSHIFTS_DIR || path.join(__dirname, 'data');
app.locals.polygonStatsDataDir = process.env.POLYGON_STATS_DATA_DIR || path.join(__dirname, 'data');
app.locals.polygonStatsPolygonsDir = process.env.POLYGON_STATS_POLYGONS_DIR || path.join(app.locals.polygonStatsDataDir, 'polygons');
app.locals.polygonStatsHistoryPath = process.env.POLYGON_STATS_HISTORY_PATH || path.join(app.locals.polygonStatsDataDir, 'polygon-stats-history.json');
app.locals.polygonStatsMonthlyAveragesPath = process.env.POLYGON_STATS_MONTHLY_AVERAGES_PATH || path.join(app.locals.polygonStatsDataDir, 'polygon-stats-monthly-averages.json');
app.locals.polygonMachineFilterDataDir = process.env.POLYGON_MACHINE_FILTER_DATA_DIR || path.join(__dirname, 'data');
app.locals.polygonMachineFilterPolygonsDir = process.env.POLYGON_MACHINE_FILTER_POLYGONS_DIR || path.join(app.locals.polygonMachineFilterDataDir, 'polygons');


function millisecondsUntilNextDailyRun(timeValue = process.env.POLYGON_STATS_DAILY_TIME || '15:00', now = new Date()) {
    const [hourRaw, minuteRaw] = String(timeValue || '15:00').split(':');
    const parsedHour = Number(hourRaw);
    const parsedMinute = Number(minuteRaw);
    const hour = Math.min(23, Math.max(0, Number.isFinite(parsedHour) ? parsedHour : 15));
    const minute = Math.min(59, Math.max(0, Number.isFinite(parsedMinute) ? parsedMinute : 0));
    const next = new Date(now.getTime());
    next.setHours(hour, minute, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    return next.getTime() - now.getTime();
}


function millisecondsUntilNextMonthlyRun(timeValue = process.env.POLYGON_STATS_MONTHLY_TIME || '15:30', now = new Date()) {
    const [hourRaw, minuteRaw] = String(timeValue || '15:30').split(':');
    const parsedHour = Number(hourRaw);
    const parsedMinute = Number(minuteRaw);
    const hour = Math.min(23, Math.max(0, Number.isFinite(parsedHour) ? parsedHour : 15));
    const minute = Math.min(59, Math.max(0, Number.isFinite(parsedMinute) ? parsedMinute : 30));
    const next = new Date(now.getTime());
    next.setDate(1);
    next.setHours(hour, minute, 0, 0);
    if (next <= now) next.setMonth(next.getMonth() + 1, 1);
    return next.getTime() - now.getTime();
}

function activeScheduledCities() {
    return listCities().filter((city) => city.isActive !== false);
}

async function runScheduledForActiveCities({ targetApp = app, cities = activeScheduledCities(), jobName = 'scheduled job', runCity, logger = console } = {}) {
    if (typeof runCity !== 'function') throw new Error('runCity is required');
    const results = [];
    const errors = [];
    for (const city of cities) {
        const cityName = city?.name || String(city || '').trim();
        if (!cityName) continue;
        try {
            results.push(await runCity(targetApp, cityName, city));
        } catch (error) {
            const entry = { city: cityName, error: error.message };
            errors.push(entry);
            const message = `⚠️ Ошибка ${jobName} (${cityName}):`;
            if (logger.error) logger.error(message, error.message);
            else console.error(message, error.message);
        }
    }
    return { results, errors };
}

function createVendingsPrewarmQueue(prewarmFn, logger = console) {
    let running = false;
    let queued = false;
    const run = async () => {
        if (running) {
            queued = true;
            return { queued: true };
        }
        running = true;
        try {
            do {
                queued = false;
                await prewarmFn();
            } while (queued);
            return { queued: false };
        } catch (error) {
            logger.error ? logger.error('⚠️ Ошибка прогрева cache vendings:', error.message) : console.error('⚠️ Ошибка прогрева cache vendings:', error.message);
            return { error };
        } finally {
            running = false;
        }
    };
    return { run, state: () => ({ running, queued }) };
}

function startPolygonStatsVendingsWatcher(targetApp = app) {
    const dataDir = targetApp.locals.polygonStatsDataDir;
    if (!dataDir || targetApp.locals.polygonStatsVendingsWatcherStarted) return null;
    targetApp.locals.polygonStatsVendingsWatcherStarted = true;
    const queue = createVendingsPrewarmQueue(async () => {
        const result = await require('./services/vendingsPreparedService').ensurePreparedVendings(dataDir);
        if (result) console.log(`📦 Vendings cache warmed: ${result.vendingsFile}, rows: ${result.rows}`);
    });
    targetApp.locals.polygonStatsVendingsPrewarmQueue = queue;
    const prewarm = () => queue.run();
    prewarm();
    const sourceDir = vendingsSourceDir(dataDir);
    if (!fs.existsSync(sourceDir)) return null;
    let timer = null;
    try {
        const watcher = fs.watch(sourceDir, (_eventType, fileName) => {
            if (!/^vendings?(?: \(\d+\))?\.csv$/i.test(String(fileName || ''))) return;
            clearTimeout(timer);
            timer = setTimeout(prewarm, 1500);
        });
        targetApp.locals.polygonStatsVendingsWatcher = watcher;
        return watcher;
    } catch (error) {
        console.error('⚠️ Не удалось запустить watcher vendings:', error.message);
        return null;
    }
}

async function capturePolygonStatsForApp(targetApp = app, city = 'Москва') {
    return await recordPolygonStatsSnapshotAsync({
        city,
        dataDir: targetApp.locals.polygonStatsDataDir,
        polygonsDir: targetApp.locals.polygonStatsPolygonsDir,
        historyPath: targetApp.locals.polygonStatsHistoryPath
    });
}

async function capturePolygonStatsForAllCities(targetApp = app) {
    return await runScheduledForActiveCities({
        targetApp,
        jobName: 'записи статистики полигонов',
        runCity: (runApp, cityName) => capturePolygonStatsForApp(runApp, cityName)
    });
}

function scheduleDailyPolygonStatsCapture(targetApp = app) {
    const run = async () => {
        try {
            const { results } = await capturePolygonStatsForAllCities(targetApp);
            results.forEach((result) => console.log(`📈 Статистика полигонов записана: ${result.snapshot.city || 'Москва'} ${result.snapshot.snapshotDate}, полигонов: ${result.snapshot.polygons.length}, storage: ${result.storage}`));
        } catch (error) {
            console.error('⚠️ Ошибка записи статистики полигонов:', error.message);
        } finally {
            setManagedTimeout(targetApp, 'polygonStatsDailyTimer', run, millisecondsUntilNextDailyRun());
        }
    };
    return setManagedTimeout(targetApp, 'polygonStatsDailyTimer', run, millisecondsUntilNextDailyRun());
}


async function capturePolygonStatsMonthlyAverageForApp(targetApp = app, city = 'Москва') {
    return await recordPolygonStatsMonthlyAverageAsync({
        city,
        dataDir: targetApp.locals.polygonStatsDataDir,
        historyPath: targetApp.locals.polygonStatsHistoryPath,
        monthlyPath: targetApp.locals.polygonStatsMonthlyAveragesPath
    });
}

async function capturePolygonStatsMonthlyAverageForAllCities(targetApp = app) {
    return await runScheduledForActiveCities({
        targetApp,
        jobName: 'средней статистики полигонов',
        runCity: (runApp, cityName) => capturePolygonStatsMonthlyAverageForApp(runApp, cityName)
    });
}

function scheduleMonthlyPolygonStatsAverage(targetApp = app) {
    const run = async () => {
        try {
            const { results } = await capturePolygonStatsMonthlyAverageForAllCities(targetApp);
            results.forEach((result) => console.log(`📊 Средняя статистика полигонов за месяц записана: ${result.average.city || 'Москва'} ${result.average.month}, полигонов: ${result.average.polygons.length}, storage: ${result.storage}`));
        } catch (error) {
            console.error('⚠️ Ошибка записи средней статистики полигонов за месяц:', error.message);
        } finally {
            setManagedTimeout(targetApp, 'polygonStatsMonthlyTimer', run, millisecondsUntilNextMonthlyRun());
        }
    };
    return setManagedTimeout(targetApp, 'polygonStatsMonthlyTimer', run, millisecondsUntilNextMonthlyRun());
}

// Middleware
app.disable('x-powered-by');
app.use(requestIdMiddleware);
app.use(securityHeaders);
app.use('/api/public/client-metrics', express.json({ limit: '4kb' }));
app.use(express.json({ limit: '1mb' }));
app.post('/api/public/client-metrics', require('./services/clientTelemetry').receive);
app.get('/api/public/site-version', require('./services/siteRelease').sendSiteVersion);
app.get('/health', sendHealth);
app.get('/ready', sendReady);
app.use(requirePageAuth);
app.use('/uploads', requireUploadAccess, express.static(path.join(process.cwd(), 'uploads')));
const assetVersions = require('./config/assetVersions.json');
app.use('/operation-upload.html', requireAdminPage);
app.use(express.static('public', { setHeaders(res, file) {
    const name = path.basename(file), version = assetVersions[name];
    if (version) res.setHeader('Cache-Control', res.req.query.v === version ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate');
    else if (file.endsWith('.html')) res.setHeader('Cache-Control', 'private, no-store');
} }));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); }, requireAuthForActions);
app.use('/api/operation-statistics', require('./routes/operationStatistics'));

app.post('/api/login', async (req, res) => {
    try {
        const { login, password } = req.body || {};
        if (isLoginRateLimited(req, login)) {
            recordLoginRateLimited();
            await logAudit({ entityType: 'auth', entityId: String(login || ''), action: 'login_rate_limited', createdBy: String(login || ''), after: { ip: getClientIp(req), requestId: req.requestId } });
            return res.status(429).json({ error: 'Слишком много попыток входа. Попробуйте позже.' });
        }
        const user = await verifyCredentials(login, password);
        if (!user) {
            recordLoginFailure(req, login);
            recordFailedLoginMetric();
            await logAudit({ entityType: 'auth', entityId: String(login || ''), action: 'login_failed', createdBy: String(login || ''), after: { ip: getClientIp(req), requestId: req.requestId } });
            return res.status(401).json({ error: 'Неверные данные' });
        }
        clearLoginFailures(req, login);
        await logAudit({ entityType: 'auth', entityId: user.id, action: 'login_success', createdBy: user.login, after: { ip: getClientIp(req) } });
        res.setHeader('Set-Cookie', buildAuthCookie(encodeURIComponent(signAuth(user))));
        return res.json({ success: true, user });
    } catch (error) {
        console.error('Login failed:', error.message);
        return res.status(500).json({ error: 'Ошибка авторизации' });
    }
});

app.get('/api/me', (req, res) => {
    return res.json({ user: req.authUser || null });
});


app.put('/api/me/password', async (req, res) => {
    try {
        if (!req.authUser) return res.status(401).json({ error: 'Требуется авторизация' });
        await changeOwnPassword(req.authUser.id, req.body?.currentPassword, req.body?.newPassword);
        res.setHeader('Set-Cookie', buildAuthCookie('', '; Max-Age=0'));
        await logAudit({ entityType: 'auth', entityId: req.authUser.id, action: 'password_changed_session_invalidated', createdBy: req.authUser.login });
        return res.json({ success: true, requireLogin: true });
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

app.post('/api/logout', (req, res) => {
    res.setHeader('Set-Cookie', buildAuthCookie('', '; Max-Age=0'));
    return res.json({ success: true });
});

app.get('/login', async (req, res) => {
    try {
        if (await hasSessionAuth(req)) return res.redirect('/schedule');
    } catch (error) {
        console.error('Auth check failed:', error.message);
    }
    return res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Маршруты
app.use('/', routes);

// Страница зарплаты
app.get('/salary', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'salary.html'));
});

app.get('/nrp', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'nrp.html'));
});

app.get('/schedule', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'schedule.html'));
});

app.get('/supervisor-schedule', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'supervisor-schedule.html'));
});

app.get('/compensations', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'compensations.html'));
});

app.get('/red-list', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'red-list.html'));
});

app.get('/settings', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'settings.html'));
});

app.get('/heatmap', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'heatmap.html'));
});

app.get('/polygon-stats', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'polygon-stats.html'));
});

app.use('/polygon-stats-map', require('./routes/franchiseMaps'));
app.get('/polygon-stats-map', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'polygon-stats-map.html'));
});

app.get('/tasks-map', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'tasks-map.html'));
});
app.get('/air-tasks-map', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'air-tasks-map.html'));
});
app.get('/air-polygon-stats', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'air-polygon-stats.html'));
});

app.get('/polygon-machine-filter', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'polygon-machine-filter.html'));
});

app.get('/vending-upload', (req, res) => res.sendFile(path.join(__dirname, 'public', 'vending-upload.html')));
app.get('/report-form', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'report-form.html'));
});


app.get('/street-workers', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'street-workers.html'));
});

app.get('/operation-statistics', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'operation-statistics.html')));
app.get('/operation-upload', requireAdminPage, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'operation-upload.html')));
app.get('/operation-upload.html', requireAdminPage, (_req, res) => res.sendFile(path.join(__dirname, 'public', 'operation-upload.html')));

app.get('/report-form-statistics', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'report-form-statistics.html')));

app.get('/report-form-admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'report-form-admin.html'));
});

app.get('/uploads/report-form/:filename/preview', requireUploadAccess, async (req, res) => {
    try {
        const file = await require('./services/reportPhotoPreview').reportPhotoPreview(path.join(process.cwd(), 'uploads/report-form'), req.params.filename);
        res.set('Cache-Control', 'private, max-age=300').sendFile(file, { dotfiles: 'allow' });
    } catch (error) { res.status(error.code === 'ENOENT' ? 404 : error.status || 415).end(); }
});

app.get('/updates', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(__dirname, 'public', 'updates.html'));
});

async function startServer() {
    if (hasConfig()) {
        try {
            const dbReady = await initDb();
            if (dbReady) {
                await seedAuthUsersFromConfig();
                console.log('✅ MySQL подключен: таблицы приложения готовы, пользователи авторизации загружены');
            } else {
                console.warn('⚠️ MySQL недоступен: функции с сохранением в базе могут не работать');
            }
        } catch (error) {
            console.error('⚠️ Ошибка инициализации MySQL:', error.message);
        }
    }

    require('./services/operationImportService').startImportWorker();
    require('./services/workshiftsSource').startRemoteWorkshiftsRefresh(app);
    require('./services/reportFormDuplicateFiles').startDuplicatePhotoCleanup();
    require('./services/reportResumableUploads').startUploadCleanup();
    startPolygonStatsVendingsWatcher(app);
    scheduleDailyPolygonStatsCapture(app);
    scheduleMonthlyPolygonStatsAverage(app);

    const sslKeyPath = path.join(__dirname, 'ssl.key');
    const sslCertPath = path.join(__dirname, 'ssl.crt');
    const sslCaPath = path.join(__dirname, 'ssl_ca.crt');
    const hasSslFiles = fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath);

    if (hasSslFiles) {
        const leafCertificate = fs.readFileSync(sslCertPath, 'utf8').trim();
        const intermediateCertificate = fs.existsSync(sslCaPath)
            ? fs.readFileSync(sslCaPath, 'utf8').trim()
            : '';
        const credentials = {
            key: fs.readFileSync(sslKeyPath, 'utf8'),
            // Send the intermediate CA with the leaf certificate. Clients must not
            // have to download the missing issuer from GlobalSign AIA themselves.
            cert: [leafCertificate, intermediateCertificate].filter(Boolean).join('\n') + '\n'
        };

        // Serve plain HTTP only to redirect visitors to HTTPS. Without this
        // listener, port 80 times out and users opening an http:// link cannot
        // reach the site even though HTTPS on port 443 is healthy.
        const HTTP_PORT = parseInt(process.env.HTTP_PORT || '80', 10);
        const httpRedirectServer = http.createServer((req, res) => {
            const requestPath = typeof req.url === 'string' && req.url.startsWith('/')
                ? req.url
                : '/';
            res.writeHead(308, {
                Location: `https://${DOMAIN}${requestPath}`,
                'Cache-Control': 'no-store'
            });
            res.end();
        });
        httpRedirectServer.on('error', error => {
            console.error(`\n⚠️ HTTP redirect listener could not start on port ${HTTP_PORT}: ${error.message}`);
            console.error('Open TCP port 80 in Windows Firewall and ensure no other service owns it.');
        });
        httpRedirectServer.listen(HTTP_PORT, HOST, () => {
            console.log(`↪️ HTTP redirect enabled on http://${DOMAIN}:${HTTP_PORT} → https://${DOMAIN}`);
        });

        https.createServer(credentials, app).listen(PORT, HOST, () => {
            console.log(`\n🔐 HTTPS сервер запущен на https://${DOMAIN}:${PORT}`);
            console.log(`📋 Слоты: https://${DOMAIN}:${PORT}`);
            console.log(`💰 Зарплата: https://${DOMAIN}:${PORT}/salary`);
            console.log(`📊 NRP: https://${DOMAIN}:${PORT}/nrp`);
            console.log(`➕ Компенсации: https://${DOMAIN}:${PORT}/compensations`);
            console.log(`🚨 Красный список: https://${DOMAIN}:${PORT}/red-list`);
            console.log(`⚙️ Настройки: https://${DOMAIN}:${PORT}/settings`);
            console.log(`📁 SSL key: ${sslKeyPath}`);
            console.log(`📁 SSL cert: ${sslCertPath}\n`);
        });
        return;
    }

    app.listen(PORT, HOST, () => {
    console.log(`\n🚀 Сервер запущен на http://${DOMAIN}:${PORT}`);
    console.log(`📋 Слоты: http://${DOMAIN}:${PORT}`);
    console.log(`💰 Зарплата: http://${DOMAIN}:${PORT}/salary`);
    console.log(`📊 NRP: http://${DOMAIN}:${PORT}/nrp`);
    console.log(`➕ Компенсации: http://${DOMAIN}:${PORT}/compensations`);
    console.log(`🚨 Красный список: http://${DOMAIN}:${PORT}/red-list`);
    console.log(`⚙️ Настройки: http://${DOMAIN}:${PORT}/settings`);
    console.log(`📁 CSV файл ожидается: ${app.locals.csvPath}`);
    console.log(`📁 Workshifts директория: ${app.locals.workshiftsDir}\n`);
    });
}

if (require.main === module) {
    startServer();
}

module.exports = { app, startServer, signAuth, verifyAuthToken, moduleForPath, isTrustedRequestOrigin, MAX_SAFE_TIMEOUT_MS, setManagedTimeout, createVendingsPrewarmQueue, millisecondsUntilNextDailyRun, millisecondsUntilNextMonthlyRun, runScheduledForActiveCities, startPolygonStatsVendingsWatcher, scheduleDailyPolygonStatsCapture, scheduleMonthlyPolygonStatsAverage, capturePolygonStatsForApp, capturePolygonStatsForAllCities, capturePolygonStatsMonthlyAverageForApp, capturePolygonStatsMonthlyAverageForAllCities };

