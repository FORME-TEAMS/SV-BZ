import { initDatabase, pool } from './src/database.js';
import { createApp } from './src/app.js';
import { createBot } from './src/bot.js';
import { CONFIG } from './config.js';
import winston from 'winston';

// Настройка логгера
const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
    ),
    transports: [
        new winston.transports.File({ filename: 'error.log', level: 'error' }),
        new winston.transports.File({ filename: 'combined.log' }),
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        })
    ]
});

async function start() {
    try {
        // Инициализация БД
        await initDatabase();
        logger.info('База данных инициализирована');

        // Создание Express приложения
        const app = createApp(pool);
        
        // Создание бота
        const bot = createBot(pool, logger);
        
        // Запуск Express
        const PORT = CONFIG.PORT || 3000;
        app.listen(PORT, () => {
            logger.info(`🚀 Приложение запущено на порту ${PORT}`);
            logger.info(`🌐 Веб-дашборд: http://localhost:${PORT}`);
        });

        // Запуск бота
        bot.launch()
            .then(() => logger.info('✅ Telegram бот успешно запущен!'))
            .catch(err => {
                logger.error('❌ Ошибка запуска Telegram бота:', err.message);
                logger.info('⚠️  Запускаем только веб-сервер...');
            });

        // Graceful shutdown
        process.once('SIGINT', () => {
            bot.stop('SIGINT');
            process.exit(0);
        });

        process.once('SIGTERM', () => {
            bot.stop('SIGTERM');
            process.exit(0);
        });

    } catch (error) {
        logger.error('Ошибка запуска приложения:', error);
        process.exit(1);
    }
}

start();