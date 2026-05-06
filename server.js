const express = require('express');
const path = require('path');
const fs = require('fs');
const https = require('https');
const crypto = require('crypto');
const routes = require('./routes');
const { initDb, hasConfig } = require('./services/db');
const { findActiveUser, verifyCredentials, seedAuthUsersFromConfig } = require('./services/authService');

const app = express();
const PORT = parseInt(process.env.PORT || '443', 10);
const DOMAIN = process.env.DOMAIN || 'sv-bz.ru';
const HOST = process.env.HOST || '0.0.0.0';
const AUTH_COOKIE = 'app_auth';
const AUTH_SECRET = process.env.AUTH_SECRET || 'money-app-auth-secret';





function signAuth(login) {
    const payload = Buffer.from(JSON.stringify({ login, ts: Date.now() })).toString('base64url');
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
        return await findActiveUser(parsed.login);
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

async function requirePageAuth(req, res, next) {
    const openPaths = ['/login', '/api/login', '/style.css'];
    if (openPaths.includes(req.path)) return next();
    try {
        if (await hasSessionAuth(req)) return next();
    } catch (error) {
        console.error('Auth check failed:', error.message);
    }
    return res.redirect('/login');
}

async function getValidBasicAuthUser(req) {
    const header = req.headers.authorization || '';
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
    if (req.path === '/login') return next();
    const isReadOnlyMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (isReadOnlyMethod) return next();

    try {
        if (await hasSessionAuth(req) || setRequestUser(req, await getValidBasicAuthUser(req))) return next();
    } catch (error) {
        console.error('Auth check failed:', error.message);
    }

    return res.status(401).json({ error: 'Требуется авторизация для изменения данных' });
}

// Настройка путей
app.locals.csvPath = path.join(__dirname, 'data', 'bookings.csv');
app.locals.workshiftsDir = process.env.WORKSHIFTS_DIR || 'C:\\Users\\Администратор\\Downloads';

// Middleware
app.use(express.json());
app.use(requirePageAuth);
app.use(express.static('public'));
app.use('/api', requireAuthForActions);

app.post('/api/login', async (req, res) => {
    try {
        const { login, password } = req.body || {};
        const user = await verifyCredentials(login, password);
        if (!user) return res.status(401).json({ error: 'Неверные данные' });
        res.setHeader('Set-Cookie', `${AUTH_COOKIE}=${encodeURIComponent(signAuth(user.login))}; Path=/; HttpOnly; SameSite=Lax`);
        return res.json({ success: true, user: { login: user.login } });
    } catch (error) {
        console.error('Login failed:', error.message);
        return res.status(500).json({ error: 'Ошибка авторизации' });
    }
});

app.get('/api/me', (req, res) => {
    return res.json({ user: req.authUser || null });
});

app.get('/login', async (req, res) => {
    try {
        if (await hasSessionAuth(req)) return res.redirect('/');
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

// Страница муверов/инженеров
app.get('/engineers', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'engineers.html'));
});

app.get('/nrp', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'nrp.html'));
});

app.get('/tasks', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'tasks.html'));
});

app.get('/compensations', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'compensations.html'));
});

app.get('/red-list', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'red-list.html'));
});

app.get('/consumables', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'consumables.html'));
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
            console.error('⚠️ Ошибка инициализации MySQL, используется JSON fallback:', error.message);
        }
    }

    const sslKeyPath = path.join(__dirname, 'ssl.key');
    const sslCertPath = path.join(__dirname, 'ssl.crt');
    const hasSslFiles = fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath);

    if (hasSslFiles) {
        const credentials = {
            key: fs.readFileSync(sslKeyPath, 'utf8'),
            cert: fs.readFileSync(sslCertPath, 'utf8')
        };

        https.createServer(credentials, app).listen(PORT, HOST, () => {
            console.log(`\n🔐 HTTPS сервер запущен на https://${DOMAIN}:${PORT}`);
            console.log(`📋 Слоты: https://${DOMAIN}:${PORT}`);
            console.log(`💰 Зарплата: https://${DOMAIN}:${PORT}/salary`);
            console.log(`📊 NRP: https://${DOMAIN}:${PORT}/nrp`);
            console.log(`➕ Компенсации: https://${DOMAIN}:${PORT}/compensations`);
            console.log(`🚨 Красный список: https://${DOMAIN}:${PORT}/red-list`);
            console.log(`📦 Расходники: https://${DOMAIN}:${PORT}/consumables`);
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
    console.log(`📦 Расходники: http://${DOMAIN}:${PORT}/consumables`);
    console.log(`📁 CSV файл ожидается: ${app.locals.csvPath}`);
    console.log(`📁 Workshifts директория: ${app.locals.workshiftsDir}\n`);
    });
}

startServer();
