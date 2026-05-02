const express = require('express');
const path = require('path');
const fs = require('fs');
const https = require('https');
const routes = require('./routes');

const app = express();
const PORT = parseInt(process.env.PORT || '443', 10);
const DOMAIN = process.env.DOMAIN || 'sv-bz.ru';
const HOST = process.env.HOST || '0.0.0.0';


const BASIC_AUTH_USERS = [
    { login: 'LifeGold', password: '0666101600zxC' }
];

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
    const isReadOnlyMethod = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (isReadOnlyMethod) return next();

    if (hasValidBasicAuth(req)) return next();

    res.setHeader('WWW-Authenticate', 'Basic realm="Restricted Area"');
    return res.status(401).json({ error: 'Требуется авторизация для изменения данных' });
}

// Настройка путей
app.locals.csvPath = path.join(__dirname, 'data', 'bookings.csv');

// Middleware
app.use(express.json());
app.use(express.static('public'));
app.use('/api', requireAuthForActions);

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

function startServer() {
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
    console.log(`📁 CSV файл ожидается: ${app.locals.csvPath}\n`);
    });
}

startServer();
