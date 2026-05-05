const express = require('express');
const path = require('path');
const fs = require('fs');
const https = require('https');
const routes = require('./routes');
const BASIC_AUTH_USERS = require('./config/authUsers');
const { initDb, hasConfig } = require('./services/db');

const app = express();
const PORT = parseInt(process.env.PORT || '443', 10);
const DOMAIN = process.env.DOMAIN || 'sv-bz.ru';
const HOST = process.env.HOST || '0.0.0.0';
const AUTH_COOKIE = 'app_auth';




function parseCookies(req) {
    const header = req.headers.cookie || '';
    return Object.fromEntries(header.split(';').filter(Boolean).map(v => {
        const idx = v.indexOf('=');
        return [v.slice(0, idx).trim(), decodeURIComponent(v.slice(idx + 1))];
    }));
}

function hasSessionAuth(req) {
    const cookies = parseCookies(req);
    return cookies[AUTH_COOKIE] === '1';
}

function requirePageAuth(req, res, next) {
    const openPaths = ['/login', '/api/login'];
    if (openPaths.includes(req.path)) return next();
    if (hasSessionAuth(req)) return next();
    return res.redirect('/login');
}

function hasValidBasicAuth(req) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Basic ')) {
        return false;
    }

    const encoded = header.slice(6);
    let decoded = '';
    try {
        decoded = Buffer.from(encoded, 'base64').toString('utf8');
    } catch (e) {
        return false;
    }

    const separatorIndex = decoded.indexOf(':');
    const login = separatorIndex >= 0 ? decoded.slice(0, separatorIndex) : '';
    const password = separatorIndex >= 0 ? decoded.slice(separatorIndex + 1) : '';

    return BASIC_AUTH_USERS.some((user) => user.login === login && user.password === password);
}

function requireAuthForActions(req, res, next) {
    if (req.path === '/login') return next();
    const isReadOnlyMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (isReadOnlyMethod) return next();

    if (hasSessionAuth(req) || hasValidBasicAuth(req)) return next();

    return res.status(401).json({ error: 'Требуется авторизация для изменения данных' });
}

// Настройка путей
app.locals.csvPath = path.join(__dirname, 'data', 'bookings.csv');
app.locals.workshiftsDir = process.env.WORKSHIFTS_DIR || 'C:\\Users\\Администратор\\Downloads';

// Middleware
app.use(express.json());
app.use(express.static('public'));
app.use(requirePageAuth);
app.use('/api', requireAuthForActions);

app.post('/api/login', (req, res) => {
    const { login, password } = req.body || {};
    const ok = BASIC_AUTH_USERS.some((u) => u.login === login && u.password === password);
    if (!ok) return res.status(401).json({ error: 'Неверные данные' });
    res.setHeader('Set-Cookie', `${AUTH_COOKIE}=1; Path=/; HttpOnly; SameSite=Lax`);
    return res.json({ success: true });
});

app.get('/login', (req, res) => {
    if (hasSessionAuth(req)) return res.redirect('/');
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

async function startServer() {
    if (hasConfig()) {
        try {
            await initDb();
            console.log('✅ MySQL подключен: таблица nrp_records готова');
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
    console.log(`📁 CSV файл ожидается: ${app.locals.csvPath}`);
    console.log(`📁 Workshifts директория: ${app.locals.workshiftsDir}\n`);
    });
}

startServer();
