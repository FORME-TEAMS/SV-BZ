const express = require('express');
const path = require('path');
const routes = require('./routes');

const app = express();
const PORT = process.env.PORT || 3300;

// Настройка путей
app.locals.csvPath = path.join(__dirname, 'data', 'bookings.csv');

// Middleware
app.use(express.json());
app.use(express.static('public'));

// Маршруты
app.use('/', routes);

// Страница зарплаты
app.get('/salary', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'salary.html'));
});

// Запуск сервера
app.listen(PORT, () => {
    console.log(`\n🚀 Сервер запущен на http://localhost:${PORT}`);
    console.log(`📋 Слоты: http://localhost:${PORT}`);
    console.log(`💰 Зарплата: http://localhost:${PORT}/salary`);
    console.log(`📁 CSV файл ожидается: ${app.locals.csvPath}\n`);
});