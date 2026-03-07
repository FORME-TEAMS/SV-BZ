// index.js - Исправленная версия с исправлением дубля расходов

import { Telegraf, Markup } from 'telegraf';
import cron from 'node-cron';
import moment from 'moment';
import mysql from 'mysql2/promise';
import winston from 'winston';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { CONFIG } from './config.js';

// Получаем __dirname для ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

// Подключение к БД
const pool = mysql.createPool(CONFIG.DATABASE);

// Инициализация базы данных
async function initDatabase() {
    try {
        // Таблица семейного бюджета
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS family_budget (
                id INT PRIMARY KEY AUTO_INCREMENT,
                total_income DECIMAL(10,2) DEFAULT 0,
                current_balance DECIMAL(10,2) DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);

        const [budgetRows] = await pool.execute('SELECT COUNT(*) as count FROM family_budget');
        if (budgetRows[0].count === 0) {
            await pool.execute('INSERT INTO family_budget (total_income, current_balance) VALUES (0, 0)');
        }

        // Таблица расходов
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS expenses (
                id INT PRIMARY KEY AUTO_INCREMENT,
                amount DECIMAL(10,2) NOT NULL,
                category VARCHAR(100) NOT NULL,
                description TEXT,
                expense_date DATE DEFAULT CURRENT_DATE,
                added_by_telegram_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_date (expense_date),
                INDEX idx_category (category)
            )
        `);

        // Таблица операций
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS operations_log (
                id INT PRIMARY KEY AUTO_INCREMENT,
                telegram_id BIGINT,
                action VARCHAR(100) NOT NULL,
                details TEXT,
                amount DECIMAL(10,2),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_action (action),
                INDEX idx_created (created_at)
            )
        `);

        // Таблица целей
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS savings_goals (
                id INT PRIMARY KEY AUTO_INCREMENT,
                name VARCHAR(100) NOT NULL,
                target_amount DECIMAL(10,2) NOT NULL,
                current_amount DECIMAL(10,2) DEFAULT 0,
                deadline DATE NOT NULL,
                is_completed BOOLEAN DEFAULT FALSE,
                created_by_telegram_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_deadline (deadline),
                INDEX idx_completed (is_completed)
            )
        `);

        // Таблица платежей
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS payment_schedule (
                id INT PRIMARY KEY AUTO_INCREMENT,
                name VARCHAR(100) NOT NULL,
                amount DECIMAL(10,2) NOT NULL,
                payment_day TINYINT NOT NULL,
                is_active BOOLEAN DEFAULT TRUE,
                created_by_telegram_id BIGINT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_active (is_active),
                INDEX idx_payment_day (payment_day)
            )
        `);

        // Таблица лимитов
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS spending_limits (
                id INT PRIMARY KEY AUTO_INCREMENT,
                limit_type ENUM('daily', 'monthly') NOT NULL,
                amount DECIMAL(10,2) NOT NULL,
                start_date DATE NOT NULL,
                end_date DATE NULL,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_type_active (limit_type, is_active),
                INDEX idx_start_date (start_date)
            )
        `);

        logger.info('База данных инициализирована');
    } catch (error) {
        logger.error('Ошибка инициализации базы данных:', error);
        throw error;
    }
}

initDatabase().catch(error => {
    logger.error('Не удалось инициализировать базу данных:', error);
});

// Создаем Express приложение
const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Создаем бота
const bot = new Telegraf(CONFIG.BOT_TOKEN);

// Хранилище состояния пользователей
const userStates = new Map();

// ============ УТИЛИТЫ ============
function isAllowedUser(ctx) {
    return CONFIG.ALLOWED_USERS.includes(ctx.from.id);
}

function formatCurrency(amount) {
    return new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency: 'RUB',
        minimumFractionDigits: 0
    }).format(amount);
}

// Получение статуса лимита
function getLimitStatus(usage) {
    if (usage >= 100) return 'exceeded';
    if (usage >= 80) return 'warning';
    return 'normal';
}

// ============ КЛАВИАТУРЫ ============
const mainMenu = Markup.keyboard([
    ['📊 Бюджет', '💰 Расходы'],
    ['📅 Платежи', '🎯 Цели'],
    ['📈 Статистика', '🏠 Дашборд'],
    ['🎚️ Лимиты', '📋 История']
]).resize();

const budgetMenu = Markup.inlineKeyboard([
    [
        Markup.button.callback('➕ Добавить доход', 'add_income'),
        Markup.button.callback('➖ Снять деньги', 'withdraw_cash')
    ],
    [
        Markup.button.callback('📊 История операций', 'operation_history'),
        Markup.button.callback('🔙 Назад', 'back_to_main')
    ]
]);

const expensesMenu = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Новый расход', 'add_expense')],
    [Markup.button.callback('📋 Сегодняшние расходы', 'today_expenses')],
    [Markup.button.callback('📊 По категориям', 'expenses_by_category')],
    [Markup.button.callback('🎯 Проверить лимиты', 'check_limits')],
    [Markup.button.callback('🗑️ Удалить расход', 'delete_expense_menu')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

const paymentsMenu = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Новый платеж', 'add_payment')],
    [Markup.button.callback('📋 Активные платежи', 'active_payments')],
    [Markup.button.callback('🗑️ Удалить платеж', 'delete_payment_menu')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

const goalsMenu = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Новая цель', 'add_goal')],
    [Markup.button.callback('📋 Мои цели', 'list_goals')],
    [Markup.button.callback('💰 Пополнить цель', 'fund_goal_menu')],
    [Markup.button.callback('✅ Завершить цель', 'complete_goal_menu')],
    [Markup.button.callback('🗑️ Удалить цель', 'delete_goal_menu')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

const limitsMenu = Markup.inlineKeyboard([
    [Markup.button.callback('🎯 Дневной лимит', 'set_daily_limit')],
    [Markup.button.callback('📅 Месячный лимит', 'set_monthly_limit')],
    [Markup.button.callback('📊 Статистика лимитов', 'limits_statistics')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

// ============ API ENDPOINTS ============

// 1. Общая статистика с лимитами
app.get('/api/stats', async (req, res) => {
    try {
        logger.info('Получен запрос на статистику');
        
        // Бюджет
        const [budget] = await pool.execute(
            'SELECT * FROM family_budget WHERE id = 1'
        );
        
        // Расходы за месяц
        const [monthExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())`
        );
        
        // Расходы за сегодня
        const [todayExpenses] = await pool.execute(
            'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
        );
        
        // Расходы по категориям (месяц)
        const [categories] = await pool.execute(
            `SELECT category, SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())
             GROUP BY category 
             ORDER BY total DESC`
        );
        
        // Ежедневные расходы (последние 30 дней)
        const [dailyExpenses] = await pool.execute(
            `SELECT DATE(expense_date) as date, SUM(amount) as total 
             FROM expenses 
             WHERE expense_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
             GROUP BY DATE(expense_date) 
             ORDER BY date`
        );
        
        // Последние операции
        const [recentOperations] = await pool.execute(
            `SELECT 
                id,
                telegram_id,
                action,
                details,
                amount,
                DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%s') as created_at,
                CASE 
                    WHEN action = 'income_added' THEN 'income'
                    WHEN action IN ('expense_added', 'expense_web', 'cash_withdrawn') THEN 'expense'
                    WHEN action LIKE 'goal%' THEN 'goal'
                    WHEN action LIKE 'payment%' THEN 'payment'
                    WHEN action LIKE 'limit%' THEN 'limit'
                    ELSE 'other'
                END as operation_type
             FROM operations_log 
             ORDER BY created_at DESC 
             LIMIT 20`
        );
        
        // Активные цели
        const [activeGoals] = await pool.execute(
            `SELECT *, (current_amount / target_amount * 100) as progress 
             FROM savings_goals 
             WHERE is_completed = FALSE 
             ORDER BY deadline`
        );
        
        // Активные платежи
        const [activePayments] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY payment_day'
        );
        
        // Расходы за прошлый месяц
        const [lastMonthExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(DATE_SUB(CURDATE(), INTERVAL 1 MONTH)) 
             AND YEAR(expense_date) = YEAR(DATE_SUB(CURDATE(), INTERVAL 1 MONTH))`
        );
        
        // Средний дневной расход
        const [avgDaily] = await pool.execute(
            `SELECT AVG(daily_total) as avg 
             FROM (
                 SELECT DATE(expense_date) as date, SUM(amount) as daily_total 
                 FROM expenses 
                 WHERE expense_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
                 GROUP BY DATE(expense_date)
             ) as daily_stats`
        );
        
        // Лимиты
        const [limits] = await pool.execute(
            `SELECT * FROM spending_limits 
             WHERE is_active = TRUE 
             AND (end_date IS NULL OR end_date >= CURDATE())
             ORDER BY limit_type, start_date DESC`
        );
        
        // Текущие лимиты
        let dailyLimit = CONFIG.DEFAULT_LIMITS.daily;
        let monthlyLimit = CONFIG.DEFAULT_LIMITS.monthly;
        
        limits.forEach(limit => {
            if (limit.limit_type === 'daily') {
                dailyLimit = limit.amount;
            } else if (limit.limit_type === 'monthly') {
                monthlyLimit = limit.amount;
            }
        });
        
        // Остаток лимитов
        const dailyRemaining = Math.max(0, dailyLimit - (todayExpenses[0]?.total || 0));
        const monthlyRemaining = Math.max(0, monthlyLimit - (monthExpenses[0]?.total || 0));
        
        // Процент использования
        const dailyUsage = dailyLimit > 0 ? ((todayExpenses[0]?.total || 0) / dailyLimit * 100) : 0;
        const monthlyUsage = monthlyLimit > 0 ? ((monthExpenses[0]?.total || 0) / monthlyLimit * 100) : 0;
        
        // Статус лимитов
        const dailyStatus = getLimitStatus(dailyUsage);
        const monthlyStatus = getLimitStatus(monthlyUsage);
        
        const response = {
            success: true,
            data: {
                budget: budget[0] || { 
                    id: 1,
                    total_income: 0, 
                    current_balance: 0,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                },
                expenses: {
                    today: todayExpenses[0]?.total || 0,
                    month: monthExpenses[0]?.total || 0,
                    last_month: lastMonthExpenses[0]?.total || 0,
                    avg_daily: avgDaily[0]?.avg || 0,
                    categories: categories || [],
                    daily: dailyExpenses || []
                },
                limits: {
                    daily: {
                        limit: dailyLimit,
                        used: todayExpenses[0]?.total || 0,
                        remaining: dailyRemaining,
                        usage: Math.min(100, dailyUsage),
                        status: dailyStatus
                    },
                    monthly: {
                        limit: monthlyLimit,
                        used: monthExpenses[0]?.total || 0,
                        remaining: monthlyRemaining,
                        usage: Math.min(100, monthlyUsage),
                        status: monthlyStatus
                    }
                },
                goals: activeGoals || [],
                payments: activePayments || [],
                recent: {
                    operations: recentOperations || []
                }
            }
        };
        
        res.json(response);
        
    } catch (error) {
        logger.error('API Error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message,
            stack: error.stack
        });
    }
});

// 2. Установка лимита
app.post('/api/set-limit', async (req, res) => {
    try {
        const { type, amount } = req.body;
        
        if (!type || !amount) {
            return res.status(400).json({ error: 'Укажите тип и сумму лимита' });
        }
        
        if (type !== 'daily' && type !== 'monthly') {
            return res.status(400).json({ error: 'Тип лимита должен быть daily или monthly' });
        }
        
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        // Деактивируем старые лимиты этого типа
        await pool.execute(
            'UPDATE spending_limits SET is_active = FALSE WHERE limit_type = ? AND is_active = TRUE',
            [type]
        );
        
        // Добавляем новый лимит
        let startDate;
        if (type === 'daily') {
            startDate = new Date().toISOString().split('T')[0];
        } else {
            startDate = new Date().toISOString().split('T')[0].slice(0, 7) + '-01';
        }
        
        await pool.execute(
            'INSERT INTO spending_limits (limit_type, amount, start_date) VALUES (?, ?, ?)',
            [type, amountNum, startDate]
        );
        
        // Логируем операцию
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'limit_set', `Установлен ${type === 'daily' ? 'дневной' : 'месячный'} лимит: ${formatCurrency(amountNum)}`, amountNum]
        );
        
        res.json({ success: true, message: 'Лимит установлен' });
        
    } catch (error) {
        logger.error('Set Limit API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 3. Добавление расхода через API (ИСПРАВЛЕН ДУБЛЬ!)
// 3. Добавление расхода через API (ИСПРАВЛЕН ДУБЛЬ!)
app.post('/api/add-expense', async (req, res) => {
    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        
        const { amount, category, description } = req.body;
        
        if (!amount || !category) {
            return res.status(400).json({ error: 'Укажите сумму и категорию' });
        }
        
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        // Проверяем баланс
        const [budget] = await connection.execute(
            'SELECT current_balance FROM family_budget WHERE id = 1'
        );
        
        if (budget[0].current_balance < amountNum) {
            await connection.rollback();
            return res.status(400).json({ error: 'Недостаточно средств на счету' });
        }
        
        // ВАЖНО: ТОЛЬКО ОДИН РАЗ списываем со счета!
        await connection.execute(
            'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
            [amountNum]
        );
        
        // ВАЖНО: ТОЛЬКО ОДИН РАЗ сохраняем расход
        await connection.execute(
            'INSERT INTO expenses (amount, category, description, added_by_telegram_id, expense_date) VALUES (?, ?, ?, ?, CURDATE())',
            [amountNum, category, description || '', 0]
        );
        
        // Получаем лимиты для информации (после сохранения расхода)
        const [todayExpenses] = await connection.execute(
            'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
        );
        
        const [dailyLimit] = await connection.execute(
            `SELECT amount FROM spending_limits 
             WHERE limit_type = 'daily' 
             AND is_active = TRUE 
             AND (end_date IS NULL OR end_date >= CURDATE())
             ORDER BY start_date DESC LIMIT 1`
        );
        
        const [monthExpenses] = await connection.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())`
        );
        
        const [monthlyLimit] = await connection.execute(
            `SELECT amount FROM spending_limits 
             WHERE limit_type = 'monthly' 
             AND is_active = TRUE 
             AND (end_date IS NULL OR end_date >= CURDATE())
             ORDER BY start_date DESC LIMIT 1`
        );
        
        // ВАЖНО: ТОЛЬКО ОДИН РАЗ логируем операцию
        const cleanCategory = category.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'expense_web', `Расход через веб: ${cleanCategory}${description ? ' - ' + description : ''}`, amountNum]
        );
        
        await connection.commit();
        
        // Вычисляем новые значения для уведомлений
        const newDailyTotal = todayExpenses[0]?.total || 0;
        const newMonthlyTotal = monthExpenses[0]?.total || 0;
        const limitAmount = dailyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.daily;
        const monthlyLimitAmount = monthlyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.monthly;
        
        const dailyUsage = limitAmount > 0 ? (newDailyTotal / limitAmount * 100).toFixed(1) : 0;
        const monthlyUsage = monthlyLimitAmount > 0 ? (newMonthlyTotal / monthlyLimitAmount * 100).toFixed(1) : 0;
        
        let message = '✅ Расход успешно добавлен';
        const warnings = [];
        
        // Только предупреждения, а не запреты
        if (dailyUsage >= 100) {
            warnings.push(`🚨 Дневной лимит превышен на ${formatCurrency(newDailyTotal - limitAmount)} (${dailyUsage}%)`);
        } else if (dailyUsage >= 80) {
            warnings.push(`⚠️ Дневной лимит почти исчерпан: ${dailyUsage}%`);
        }
        
        if (monthlyUsage >= 100) {
            warnings.push(`🚨 Месячный лимит превышен на ${formatCurrency(newMonthlyTotal - monthlyLimitAmount)} (${monthlyUsage}%)`);
        } else if (monthlyUsage >= 80) {
            warnings.push(`⚠️ Месячный лимит почти исчерпан: ${monthlyUsage}%`);
        }
        
        if (warnings.length > 0) {
            message += `. Внимание: ${warnings.join(', ')}`;
        }
        
        res.json({ 
            success: true, 
            message: message,
            warnings: warnings.length > 0 ? warnings : undefined,
            limits: {
                daily: {
                    used: newDailyTotal,
                    limit: limitAmount,
                    remaining: Math.max(0, limitAmount - newDailyTotal),
                    usage: dailyUsage,
                    status: getLimitStatus(dailyUsage)
                },
                monthly: {
                    used: newMonthlyTotal,
                    limit: monthlyLimitAmount,
                    remaining: Math.max(0, monthlyLimitAmount - newMonthlyTotal),
                    usage: monthlyUsage,
                    status: getLimitStatus(monthlyUsage)
                }
            }
        });
        
    } catch (error) {
        if (connection) await connection.rollback();
        logger.error('Add Expense API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    } finally {
        if (connection) connection.release();
    }
});

// 4. Получение лимитов
app.get('/api/limits', async (req, res) => {
    try {
        const [limits] = await pool.execute(
            `SELECT * FROM spending_limits 
             WHERE is_active = TRUE 
             ORDER BY limit_type, start_date DESC`
        );
        
        // Расходы за сегодня
        const [todayExpenses] = await pool.execute(
            'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
        );
        
        // Расходы за месяц
        const [monthExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())`
        );
        
        const response = {
            daily: {
                limit: CONFIG.DEFAULT_LIMITS.daily,
                used: todayExpenses[0]?.total || 0,
                remaining: CONFIG.DEFAULT_LIMITS.daily - (todayExpenses[0]?.total || 0),
                usage: 0,
                status: 'normal'
            },
            monthly: {
                limit: CONFIG.DEFAULT_LIMITS.monthly,
                used: monthExpenses[0]?.total || 0,
                remaining: CONFIG.DEFAULT_LIMITS.monthly - (monthExpenses[0]?.total || 0),
                usage: 0,
                status: 'normal'
            }
        };
        
        // Обновляем из БД
        limits.forEach(limit => {
            if (limit.limit_type === 'daily') {
                response.daily.limit = limit.amount;
                response.daily.remaining = limit.amount - response.daily.used;
            } else if (limit.limit_type === 'monthly') {
                response.monthly.limit = limit.amount;
                response.monthly.remaining = limit.amount - response.monthly.used;
            }
        });
        
        // Рассчитываем проценты и статусы
        response.daily.usage = response.daily.limit > 0 ? 
            (response.daily.used / response.daily.limit * 100) : 0;
        response.monthly.usage = response.monthly.limit > 0 ? 
            (response.monthly.used / response.monthly.limit * 100) : 0;
        
        response.daily.status = getLimitStatus(response.daily.usage);
        response.monthly.status = getLimitStatus(response.monthly.usage);
        
        res.json({
            success: true,
            data: response
        });
        
    } catch (error) {
        logger.error('Limits API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 5. Статистика за период
app.get('/api/stats/period', async (req, res) => {
    try {
        const { start, end } = req.query;
        
        if (!start || !end) {
            return res.status(400).json({ error: 'Укажите start и end даты (YYYY-MM-DD)' });
        }
        
        // Расходы за период
        const [periodExpenses] = await pool.execute(
            `SELECT category, SUM(amount) as total 
             FROM expenses 
             WHERE expense_date BETWEEN ? AND ?
             GROUP BY category 
             ORDER BY total DESC`,
            [start, end]
        );
        
        // Расходы по дням
        const [dailyExpenses] = await pool.execute(
            `SELECT DATE(expense_date) as date, SUM(amount) as total 
             FROM expenses 
             WHERE expense_date BETWEEN ? AND ?
             GROUP BY DATE(expense_date) 
             ORDER BY date`,
            [start, end]
        );
        
        const total = periodExpenses.reduce((sum, item) => sum + (item.total || 0), 0);
        
        res.json({
            success: true,
            data: {
                period: { start, end },
                total: total,
                categories: periodExpenses,
                daily: dailyExpenses
            }
        });
        
    } catch (error) {
        logger.error('Period API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 6. Экспорт данных
app.get('/api/export', async (req, res) => {
    try {
        const { start, end, format = 'json' } = req.query;
        
        let expenses;
        if (start && end) {
            [expenses] = await pool.execute(
                'SELECT * FROM expenses WHERE expense_date BETWEEN ? AND ? ORDER BY expense_date DESC',
                [start, end]
            );
        } else {
            [expenses] = await pool.execute(
                'SELECT * FROM expenses ORDER BY expense_date DESC'
            );
        }
        
        if (format === 'csv') {
            const csvData = convertToCSV(expenses);
            res.setHeader('Content-Type', 'text/csv');
            const filename = start && end 
                ? `расходы_${start}_${end}.csv` 
                : 'финансы_экспорт.csv';
            res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
            res.send(csvData);
        } else {
            res.json({
                success: true,
                data: expenses
            });
        }
        
    } catch (error) {
        logger.error('Export API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

function convertToCSV(data) {
    if (data.length === 0) return '';
    
    const headers = ['Дата', 'Категория', 'Сумма', 'Описание'];
    const csvRows = [];
    
    csvRows.push(headers.join(','));
    
    for (const row of data) {
        const values = [
            row.expense_date,
            `"${row.category}"`,
            row.amount,
            `"${(row.description || '').replace(/"/g, '""')}"`
        ];
        csvRows.push(values.join(','));
    }
    
    return csvRows.join('\n');
}

// 7. Добавление тестовых данных
app.post('/api/add-test-data', async (req, res) => {
    let connection;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        
        // Добавляем тестовый доход
        await connection.execute(
            'UPDATE family_budget SET total_income = 50000, current_balance = 50000 WHERE id = 1'
        );
        
        // Логируем доход
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'income_added', 'Тестовый доход', 50000]
        );
        
        // Добавляем тестовые расходы
        const testExpenses = [
            { amount: 1500, category: '🍔 Еда', description: 'Продукты в супермаркете' },
            { amount: 500, category: '🚗 Транспорт', description: 'Бензин' },
            { amount: 3000, category: '🏠 Квартира', description: 'Аренда' },
            { amount: 1000, category: '💊 Здоровье', description: 'Лекарства' },
            { amount: 800, category: '🎁 Развлечения', description: 'Кино' }
        ];
        
        for (const expense of testExpenses) {
            await connection.execute(
                'INSERT INTO expenses (amount, category, description, added_by_telegram_id, expense_date) VALUES (?, ?, ?, ?, CURDATE())',
                [expense.amount, expense.category, expense.description, 0]
            );
            
            // Обновляем баланс (только один раз!)
            await connection.execute(
                'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
                [expense.amount]
            );
            
            // Логируем операцию
            await connection.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [0, 'expense_web', `Расход ${expense.category}: ${expense.description}`, expense.amount]
            );
        }
        
        // Добавляем тестовые цели
        await connection.execute(
            'INSERT INTO savings_goals (name, target_amount, current_amount, deadline, created_by_telegram_id) VALUES (?, ?, ?, ?, ?)',
            ['На отпуск', 100000, 25000, '2024-07-01', 0]
        );
        
        // Логируем цель
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'goal_added', 'Цель: На отпуск', 100000]
        );
        
        // Добавляем тестовые платежи
        await connection.execute(
            'INSERT INTO payment_schedule (name, amount, payment_day, created_by_telegram_id) VALUES (?, ?, ?, ?)',
            ['Интернет', 800, 15, 0]
        );
        
        // Логируем платеж
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'payment_added', 'Платеж: Интернет', 800]
        );
        
        // Добавляем тестовый лимит
        await connection.execute(
            'INSERT INTO spending_limits (limit_type, amount, start_date) VALUES (?, ?, ?)',
            ['daily', 5000, new Date().toISOString().split('T')[0]]
        );
        
        // Логируем лимит
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'limit_set', 'Дневной лимит установлен', 5000]
        );
        
        await connection.commit();
        
        res.json({ success: true, message: 'Тестовые данные добавлены' });
        
    } catch (error) {
        if (connection) await connection.rollback();
        logger.error('Add test data error:', error);
        res.status(500).json({ success: false, error: error.message });
    } finally {
        if (connection) connection.release();
    }
});

// Главная страница
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============ TELEGRAM BOT HANDLERS ============

bot.command('start', async (ctx) => {
    if (!isAllowedUser(ctx)) {
        return ctx.reply('⛔ Доступ запрещен');
    }
    
    await ctx.reply(
        `👨‍👩‍👧 Добро пожаловать в семейный финансовый бот!\n\n` +
        `💼 *Основные функции:*\n` +
        `📊 Бюджет - управление доходами\n` +
        `💰 Расходы - учет трат\n` +
        `🎚️ Лимиты - контроль расходов\n` +
        `📅 Платежи - график регулярных платежей\n` +
        `🎯 Цели - накопления на мечты\n` +
        `📈 Статистика - аналитика\n` +
        `🏠 Дашборд - веб-панель управления\n\n` +
        `🌐 Веб-дашборд: http://localhost:3000`,
        { parse_mode: 'Markdown', ...mainMenu }
    );
});

// Главное меню
bot.hears('📊 Бюджет', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    const [budget] = await pool.execute(
        'SELECT * FROM family_budget WHERE id = 1'
    );
    
    const budgetData = budget[0] || { total_income: 0, current_balance: 0 };
    
    await ctx.reply(
        `💼 *СЕМЕЙНЫЙ БЮДЖЕТ*\n\n` +
        `💰 *Общий доход:* ${formatCurrency(budgetData.total_income)}\n` +
        `💵 *Текущий баланс:* ${formatCurrency(budgetData.current_balance)}\n` +
        `📅 *Обновлено:* ${moment(budgetData.updated_at).format('DD.MM.YYYY HH:mm')}`,
        { parse_mode: 'Markdown', ...budgetMenu }
    );
});

bot.hears('💰 Расходы', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    const [todayExpenses] = await pool.execute(
        'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
    );
    
    const [dailyLimit] = await pool.execute(
        `SELECT amount FROM spending_limits 
         WHERE limit_type = 'daily' 
         AND is_active = TRUE 
         ORDER BY start_date DESC LIMIT 1`
    );
    
    const todayTotal = todayExpenses[0]?.total || 0;
    const limit = dailyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.daily;
    const remaining = Math.max(0, limit - todayTotal);
    const usage = limit > 0 ? (todayTotal / limit * 100).toFixed(1) : 0;
    
    let limitMessage = '';
    if (todayTotal >= limit) {
        limitMessage = `\n🚨 *Дневной лимит превышен на ${formatCurrency(todayTotal - limit)}!*`;
    } else if (usage >= 80) {
        limitMessage = `\n⚠️ *Внимание:* использовано ${usage}% дневного лимита`;
    }
    
    await ctx.reply(
        `💸 *РАСХОДЫ*\n\n` +
        `📅 *Сегодня:* ${formatCurrency(todayTotal)}\n` +
        `🎯 *Дневной лимит:* ${formatCurrency(limit)}\n` +
        `💡 *Осталось:* ${formatCurrency(remaining)}\n` +
        `📊 *Использовано:* ${usage}%` +
        limitMessage,
        { parse_mode: 'Markdown', ...expensesMenu }
    );
});

bot.hears('🎚️ Лимиты', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    const [limits] = await pool.execute(
        `SELECT * FROM spending_limits 
         WHERE is_active = TRUE 
         ORDER BY limit_type, start_date DESC`
    );
    
    const [todayExpenses] = await pool.execute(
        'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
    );
    
    const [monthExpenses] = await pool.execute(
        `SELECT SUM(amount) as total 
         FROM expenses 
         WHERE MONTH(expense_date) = MONTH(CURDATE()) 
         AND YEAR(expense_date) = YEAR(CURDATE())`
    );
    
    let message = `🎚️ *ЛИМИТЫ ТРАТ*\n\n`;
    
    const dailyLimit = limits.find(l => l.limit_type === 'daily')?.amount || CONFIG.DEFAULT_LIMITS.daily;
    const dailyUsed = todayExpenses[0]?.total || 0;
    const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);
    const dailyUsage = dailyLimit > 0 ? (dailyUsed / dailyLimit * 100).toFixed(1) : 0;
    const dailyStatus = getLimitStatus(dailyUsage);
    
    message += `📅 *Дневной лимит:* ${formatCurrency(dailyLimit)}\n`;
    message += `💸 *Потрачено сегодня:* ${formatCurrency(dailyUsed)}\n`;
    message += `💡 *Осталось:* ${formatCurrency(dailyRemaining)}\n`;
    message += `📊 *Использовано:* ${dailyUsage}%\n`;
    message += `📌 *Статус:* ${dailyStatus === 'exceeded' ? '🚨 Превышен' : dailyStatus === 'warning' ? '⚠️ Внимание' : '✅ В норме'}\n\n`;
    
    const monthlyLimit = limits.find(l => l.limit_type === 'monthly')?.amount || CONFIG.DEFAULT_LIMITS.monthly;
    const monthlyUsed = monthExpenses[0]?.total || 0;
    const monthlyRemaining = Math.max(0, monthlyLimit - monthlyUsed);
    const monthlyUsage = monthlyLimit > 0 ? (monthlyUsed / monthlyLimit * 100).toFixed(1) : 0;
    const monthlyStatus = getLimitStatus(monthlyUsage);
    
    message += `📆 *Месячный лимит:* ${formatCurrency(monthlyLimit)}\n`;
    message += `💸 *Потрачено в месяце:* ${formatCurrency(monthlyUsed)}\n`;
    message += `💡 *Осталось:* ${formatCurrency(monthlyRemaining)}\n`;
    message += `📊 *Использовано:* ${monthlyUsage}%\n`;
    message += `📌 *Статус:* ${monthlyStatus === 'exceeded' ? '🚨 Превышен' : monthlyStatus === 'warning' ? '⚠️ Внимание' : '✅ В норме'}`;
    
    await ctx.reply(message, { parse_mode: 'Markdown', ...limitsMenu });
});

bot.hears('📅 Платежи', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    const [payments] = await pool.execute(
        'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY payment_day'
    );
    
    let message = `📅 *ПЛАТЕЖИ*\n\n`;
    
    if (payments.length === 0) {
        message += `Платежей нет`;
    } else {
        const today = new Date();
        const currentDay = today.getDate();
        
        payments.forEach(payment => {
            let daysLeft = payment.payment_day - currentDay;
            if (daysLeft < 0) {
                const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
                daysLeft = payment.payment_day + (lastDayOfMonth - currentDay);
            }
            
            message += `📌 *${payment.name}*\n`;
            message += `💰 ${formatCurrency(payment.amount)}\n`;
            message += `📅 ${payment.payment_day} число`;
            
            if (daysLeft === 0) {
                message += ` (⏰ *сегодня!*)\n`;
            } else {
                message += ` (⏳ через *${daysLeft}* дн.)\n`;
            }
            message += `\n`;
        });
    }
    
    await ctx.reply(message, { parse_mode: 'Markdown', ...paymentsMenu });
});

bot.hears('🎯 Цели', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    const [goals] = await pool.execute(
        `SELECT *, (current_amount / target_amount * 100) as progress 
         FROM savings_goals 
         WHERE is_completed = FALSE 
         ORDER BY deadline`
    );
    
    let message = `🎯 *ЦЕЛИ*\n\n`;
    
    if (goals.length === 0) {
        message += `Целей нет`;
    } else {
        goals.forEach(goal => {
            const progressBar = '█'.repeat(Math.floor(goal.progress / 10)) + 
                              '░'.repeat(10 - Math.floor(goal.progress / 10));
            
            message += `🎯 *${goal.name}*\n`;
            message += `${progressBar} *${goal.progress.toFixed(1)}%*\n`;
            message += `💰 ${formatCurrency(goal.current_amount)} / ${formatCurrency(goal.target_amount)}\n`;
            message += `📅 ${moment(goal.deadline).format('DD.MM.YYYY')}\n\n`;
        });
    }
    
    await ctx.reply(message, { parse_mode: 'Markdown', ...goalsMenu });
});

bot.hears('📈 Статистика', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    try {
        const [monthExpenses] = await pool.execute(
            `SELECT category, SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())
             GROUP BY category 
             ORDER BY total DESC`
        );
        
        const [totalMonth] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())`
        );
        
        const [todayExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE DATE(expense_date) = CURDATE()`
        );
        
        const [lastMonthExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(DATE_SUB(CURDATE(), INTERVAL 1 MONTH)) 
             AND YEAR(expense_date) = YEAR(DATE_SUB(CURDATE(), INTERVAL 1 MONTH))`
        );
        
        const monthTotal = totalMonth[0]?.total || 0;
        const lastMonthTotal = lastMonthExpenses[0]?.total || 0;
        const difference = monthTotal - lastMonthTotal;
        const trend = difference > 0 ? '📈' : difference < 0 ? '📉' : '➡️';
        
        let message = `📊 *СТАТИСТИКА*\n\n`;
        message += `📅 *Сегодня:* ${formatCurrency(todayExpenses[0]?.total || 0)}\n`;
        message += `📆 *Этот месяц:* ${formatCurrency(monthTotal)}\n`;
        
        if (lastMonthTotal > 0) {
            const percentage = ((difference / lastMonthTotal) * 100).toFixed(1);
            message += `📊 *К прошлому месяцу:* ${trend} ${formatCurrency(Math.abs(difference))} (${Math.abs(percentage)}%)\n`;
        }
        
        if (monthExpenses.length > 0) {
            message += `\n📋 *По категориям:*\n`;
            monthExpenses.forEach(exp => {
                const percentage = monthTotal > 0 ? ((exp.total / monthTotal) * 100).toFixed(1) : 0;
                message += `${exp.category}: ${formatCurrency(exp.total)} (${percentage}%)\n`;
            });
        } else {
            message += `\nНет расходов в этом месяце`;
        }
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...mainMenu });
    } catch (error) {
        logger.error('Статистика error:', error);
        await ctx.reply('❌ Ошибка загрузки статистики', mainMenu);
    }
});

bot.hears('🏠 Дашборд', async (ctx) => {
    await ctx.reply(
        `🌐 *Веб-дашборд доступен по ссылке:*\n` +
        `http://localhost:3000\n\n` +
        `📱 Откройте в браузере для подробной статистики и графиков!`,
        { parse_mode: 'Markdown', ...mainMenu }
    );
});

bot.hears('📋 История', async (ctx) => {
    try {
        const [operations] = await pool.execute(
            `SELECT 
                action,
                details,
                amount,
                DATE_FORMAT(created_at, '%d.%m %H:%i') as created_at
             FROM operations_log 
             ORDER BY created_at DESC 
             LIMIT 20`
        );
        
        if (operations.length === 0) {
            await ctx.reply('История операций пуста.', mainMenu);
            return;
        }
        
        let message = '📋 *ИСТОРИЯ ОПЕРАЦИЙ*\n\n';
        
        operations.forEach(op => {
            let icon = '⚙️';
            if (op.action.includes('income')) {
                icon = '💰';
            } else if (op.action.includes('expense') || op.action === 'cash_withdrawn') {
                icon = '💸';
            } else if (op.action.includes('goal')) {
                icon = '🎯';
            } else if (op.action.includes('payment')) {
                icon = '📅';
            } else if (op.action.includes('limit')) {
                icon = '🎚️';
            }
            
            message += `${icon} *${op.created_at}*\n`;
            message += `${op.details || op.action}\n`;
            if (op.amount) {
                if (op.action.includes('income')) {
                    message += `💰 +${formatCurrency(op.amount)}\n`;
                } else if (op.action.includes('expense') || op.action === 'cash_withdrawn') {
                    message += `💸 -${formatCurrency(op.amount)}\n`;
                } else {
                    message += `💰 ${formatCurrency(op.amount)}\n`;
                }
            }
            message += `\n`;
        });
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...mainMenu });
    } catch (error) {
        logger.error('История операций error:', error);
        await ctx.reply('❌ Ошибка загрузки истории', mainMenu);
    }
});

bot.hears('🔙 Назад', async (ctx) => {
    await ctx.reply('Главное меню:', mainMenu);
});

// Добавление дохода
bot.action('add_income', async (ctx) => {
    userStates.set(ctx.from.id, { action: 'awaiting_income_amount' });
    await ctx.reply('Введите сумму дохода:');
});

// Снятие наличных
bot.action('withdraw_cash', async (ctx) => {
    userStates.set(ctx.from.id, { action: 'awaiting_withdraw_amount' });
    await ctx.reply('Введите сумму для снятия:');
});

// История операций
bot.action('operation_history', async (ctx) => {
    try {
        const [operations] = await pool.execute(
            'SELECT * FROM operations_log ORDER BY created_at DESC LIMIT 10'
        );
        
        if (operations.length === 0) {
            await ctx.reply('История операций пуста.', budgetMenu);
            return;
        }
        
        let message = '📊 *ПОСЛЕДНИЕ ОПЕРАЦИИ*\n\n';
        
        operations.forEach(op => {
            const time = moment(op.created_at).format('DD.MM HH:mm');
            
            let displayText = op.details || op.action;
            let icon = '⚙️';
            
            if (op.action.includes('income')) {
                icon = '💰';
                displayText = `Доход: ${op.amount ? formatCurrency(op.amount) : ''}`;
            } else if (op.action.includes('expense') || op.action === 'cash_withdrawn') {
                icon = '💸';
                displayText = `Расход: ${op.amount ? formatCurrency(op.amount) : ''}`;
            } else if (op.action.includes('goal')) {
                icon = '🎯';
            } else if (op.action.includes('limit')) {
                icon = '🎚️';
            }
            
            message += `${icon} ${time}\n`;
            message += `${displayText}\n\n`;
        });
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...budgetMenu });
    } catch (error) {
        logger.error('История операций error:', error);
        await ctx.reply('❌ Ошибка загрузки истории', budgetMenu);
    }
});

// Добавление расхода
bot.action('add_expense', async (ctx) => {
    const categoryRows = [];
    for (let i = 0; i < CONFIG.EXPENSE_CATEGORIES.length; i += 3) {
        const row = [];
        for (let j = i; j < i + 3 && j < CONFIG.EXPENSE_CATEGORIES.length; j++) {
            row.push(
                Markup.button.callback(
                    CONFIG.EXPENSE_CATEGORIES[j], 
                    `expense_category_${j}`
                )
            );
        }
        categoryRows.push(row);
    }
    
    categoryRows.push([Markup.button.callback('🔙 Назад', 'back_to_expenses')]);
    
    await ctx.editMessageText(
        'Выберите категорию расхода:',
        Markup.inlineKeyboard(categoryRows)
    );
});

// Обработка выбора категории
CONFIG.EXPENSE_CATEGORIES.forEach((category, index) => {
    bot.action(`expense_category_${index}`, async (ctx) => {
        userStates.set(ctx.from.id, { 
            action: 'awaiting_expense_amount',
            category: category
        });
        await ctx.reply(`Категория: ${category}\n\nВведите сумму расхода:`);
    });
});

// Навигация назад
bot.action('back_to_main', async (ctx) => {
    await ctx.editMessageText('Главное меню:', mainMenu);
});

bot.action('back_to_expenses', async (ctx) => {
    await ctx.editMessageText('Меню расходов:', expensesMenu);
});

bot.action('back_to_payments', async (ctx) => {
    await ctx.editMessageText('Меню платежей:', paymentsMenu);
});

bot.action('back_to_goals', async (ctx) => {
    await ctx.editMessageText('Меню целей:', goalsMenu);
});

bot.action('back_to_limits', async (ctx) => {
    await ctx.editMessageText('Меню лимитов:', limitsMenu);
});

// Сегодняшние расходы
bot.action('today_expenses', async (ctx) => {
    try {
        const [expenses] = await pool.execute(
            'SELECT * FROM expenses WHERE DATE(expense_date) = CURDATE() ORDER BY created_at DESC'
        );
        
        if (expenses.length === 0) {
            await ctx.reply('Сегодня расходов не было.', expensesMenu);
            return;
        }
        
        let message = '📋 *СЕГОДНЯШНИЕ РАСХОДЫ*\n\n';
        let total = 0;
        
        expenses.forEach(exp => {
            message += `${exp.category}\n`;
            message += `💰 ${formatCurrency(exp.amount)}\n`;
            if (exp.description) message += `📝 ${exp.description}\n`;
            message += `🕒 ${moment(exp.created_at).format('HH:mm')}\n\n`;
            total += exp.amount;
        });
        
        message += `📊 *ИТОГО:* ${formatCurrency(total)}`;
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...expensesMenu });
    } catch (error) {
        logger.error('Сегодняшние расходы error:', error);
        await ctx.reply('❌ Ошибка загрузки расходов', expensesMenu);
    }
});

// Расходы по категориям
bot.action('expenses_by_category', async (ctx) => {
    try {
        const [categories] = await pool.execute(
            `SELECT category, SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             GROUP BY category 
             ORDER BY total DESC`
        );
        
        if (categories.length === 0) {
            await ctx.reply('Нет расходов в этом месяце.', expensesMenu);
            return;
        }
        
        const [totalMonth] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE())`
        );
        
        let message = '📊 *РАСХОДЫ ПО КАТЕГОРИЯМ*\n\n';
        
        categories.forEach(cat => {
            const percentage = totalMonth[0]?.total ? ((cat.total / totalMonth[0].total) * 100).toFixed(1) : 0;
            const progressBar = '█'.repeat(Math.floor(percentage / 5)) + '░'.repeat(20 - Math.floor(percentage / 5));
            message += `${cat.category}\n`;
            message += `${progressBar} ${percentage}%\n`;
            message += `${formatCurrency(cat.total)}\n\n`;
        });
        
        message += `📊 *ВСЕГО:* ${formatCurrency(totalMonth[0]?.total || 0)}`;
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...expensesMenu });
    } catch (error) {
        logger.error('Расходы по категориям error:', error);
        await ctx.reply('❌ Ошибка загрузки категорий', expensesMenu);
    }
});

// Проверка лимитов
bot.action('check_limits', async (ctx) => {
    try {
        const [todayExpenses] = await pool.execute(
            'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
        );
        
        const [dailyLimit] = await pool.execute(
            `SELECT amount FROM spending_limits 
             WHERE limit_type = 'daily' 
             AND is_active = TRUE 
             ORDER BY start_date DESC LIMIT 1`
        );
        
        const [monthExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())`
        );
        
        const [monthlyLimit] = await pool.execute(
            `SELECT amount FROM spending_limits 
             WHERE limit_type = 'monthly' 
             AND is_active = TRUE 
             ORDER BY start_date DESC LIMIT 1`
        );
        
        const todayTotal = todayExpenses[0]?.total || 0;
        const monthTotal = monthExpenses[0]?.total || 0;
        const dailyLimitAmount = dailyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.daily;
        const monthlyLimitAmount = monthlyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.monthly;
        
        const dailyRemaining = Math.max(0, dailyLimitAmount - todayTotal);
        const monthlyRemaining = Math.max(0, monthlyLimitAmount - monthTotal);
        const dailyUsage = dailyLimitAmount > 0 ? (todayTotal / dailyLimitAmount * 100).toFixed(1) : 0;
        const monthlyUsage = monthlyLimitAmount > 0 ? (monthTotal / monthlyLimitAmount * 100).toFixed(1) : 0;
        
        const dailyStatus = getLimitStatus(dailyUsage);
        const monthlyStatus = getLimitStatus(monthlyUsage);
        
        let message = `🎯 *ПРОВЕРКА ЛИМИТОВ*\n\n`;
        
        message += `📅 *Дневной лимит:* ${formatCurrency(dailyLimitAmount)}\n`;
        message += `💸 *Потрачено:* ${formatCurrency(todayTotal)}\n`;
        message += `💡 *Осталось:* ${formatCurrency(dailyRemaining)}\n`;
        message += `📊 *Использовано:* ${dailyUsage}%\n`;
        message += `📌 *Статус:* ${dailyStatus === 'exceeded' ? '🚨 Превышен' : dailyStatus === 'warning' ? '⚠️ Почти исчерпан' : '✅ В норме'}\n\n`;
        
        message += `📆 *Месячный лимит:* ${formatCurrency(monthlyLimitAmount)}\n`;
        message += `💸 *Потрачено:* ${formatCurrency(monthTotal)}\n`;
        message += `💡 *Осталось:* ${formatCurrency(monthlyRemaining)}\n`;
        message += `📊 *Использовано:* ${monthlyUsage}%\n`;
        message += `📌 *Статус:* ${monthlyStatus === 'exceeded' ? '🚨 Превышен' : monthlyStatus === 'warning' ? '⚠️ Почти исчерпан' : '✅ В норме'}\n\n`;
        
        message += `📋 *Рекомендации:*\n`;
        
        if (dailyStatus === 'exceeded') {
            message += `• 🚨 Дневной лимит превышен на ${formatCurrency(todayTotal - dailyLimitAmount)}\n`;
        } else if (dailyStatus === 'warning') {
            message += `• ⚠️ Дневной лимит почти исчерпан\n`;
        } else if (dailyRemaining > 0) {
            message += `• ✅ Можно потратить еще ${formatCurrency(dailyRemaining)}\n`;
        }
        
        if (monthlyStatus === 'exceeded') {
            message += `• 🚨 Месячный лимит превышен на ${formatCurrency(monthTotal - monthlyLimitAmount)}\n`;
        } else if (monthlyStatus === 'warning') {
            message += `• ⚠️ Месячный лимит почти исчерпан\n`;
        } else if (monthlyRemaining > 0) {
            message += `• ✅ В месяце доступно еще ${formatCurrency(monthlyRemaining)}\n`;
        }
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...expensesMenu });
    } catch (error) {
        logger.error('Check limits error:', error);
        await ctx.reply('❌ Ошибка проверки лимитов', expensesMenu);
    }
});

// Установка дневного лимита
bot.action('set_daily_limit', async (ctx) => {
    userStates.set(ctx.from.id, { action: 'awaiting_daily_limit' });
    await ctx.reply('Введите дневной лимит трат:');
});

// Установка месячного лимита
bot.action('set_monthly_limit', async (ctx) => {
    userStates.set(ctx.from.id, { action: 'awaiting_monthly_limit' });
    await ctx.reply('Введите месячный лимит трат:');
});

// Статистика лимитов
bot.action('limits_statistics', async (ctx) => {
    try {
        const [limitsHistory] = await pool.execute(
            `SELECT * FROM spending_limits 
             ORDER BY created_at DESC 
             LIMIT 10`
        );
        
        if (limitsHistory.length === 0) {
            await ctx.reply('История лимитов пуста.', limitsMenu);
            return;
        }
        
        let message = `📊 *ИСТОРИЯ ЛИМИТОВ*\n\n`;
        
        limitsHistory.forEach(limit => {
            const date = moment(limit.created_at).format('DD.MM.YYYY');
            const type = limit.limit_type === 'daily' ? '📅 Дневной' : '📆 Месячный';
            const status = limit.is_active ? '✅ Активен' : '❌ Не активен';
            
            message += `${type} лимит\n`;
            message += `💰 ${formatCurrency(limit.amount)}\n`;
            message += `📅 С ${limit.start_date}\n`;
            message += `📌 ${status}\n`;
            message += `🕒 ${date}\n\n`;
        });
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...limitsMenu });
    } catch (error) {
        logger.error('Limits statistics error:', error);
        await ctx.reply('❌ Ошибка загрузки статистики лимитов', limitsMenu);
    }
});

// Активные платежи
bot.action('active_payments', async (ctx) => {
    try {
        const [payments] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY payment_day'
        );
        
        if (payments.length === 0) {
            await ctx.reply('Нет активных платежей.', paymentsMenu);
            return;
        }
        
        let message = '📋 *АКТИВНЫЕ ПЛАТЕЖИ*\n\n';
        let total = 0;
        const today = new Date();
        const currentDay = today.getDate();
        
        payments.forEach(payment => {
            message += `📌 *${payment.name}*\n`;
            message += `💰 ${formatCurrency(payment.amount)}\n`;
            message += `📅 ${payment.payment_day} число\n`;
            
            let daysLeft = payment.payment_day - currentDay;
            if (daysLeft < 0) {
                const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
                daysLeft = payment.payment_day + (lastDayOfMonth - currentDay);
            }
            
            if (daysLeft === 0) {
                message += `⏰ *Платеж сегодня!*\n`;
            } else {
                message += `⏳ Через *${daysLeft}* дней\n`;
            }
            
            message += `\n`;
            total += payment.amount;
        });
        
        message += `📊 *ОБЩАЯ СУММА В МЕСЯЦ:* ${formatCurrency(total)}`;
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...paymentsMenu });
    } catch (error) {
        logger.error('Активные платежи error:', error);
        await ctx.reply('❌ Ошибка загрузки платежей', paymentsMenu);
    }
});

// Добавление платежа
bot.action('add_payment', async (ctx) => {
    userStates.set(ctx.from.id, { action: 'awaiting_payment_name' });
    await ctx.reply('Введите название платежа (например: "Интернет", "Кредит"):');
});

// Добавление цели
bot.action('add_goal', async (ctx) => {
    userStates.set(ctx.from.id, { action: 'awaiting_goal_name' });
    await ctx.reply('Введите название цели (например: "На машину", "На отпуск"):');
});

// Список целей
bot.action('list_goals', async (ctx) => {
    try {
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals WHERE is_completed = FALSE ORDER BY created_at DESC'
        );
        
        if (goals.length === 0) {
            await ctx.reply('Нет активных целей.', goalsMenu);
            return;
        }
        
        let message = '🎯 *АКТИВНЫЕ ЦЕЛИ*\n\n';
        
        goals.forEach(goal => {
            const progress = goal.target_amount > 0 ? (goal.current_amount / goal.target_amount * 100).toFixed(1) : 0;
            const progressBar = '█'.repeat(Math.floor(progress / 10)) + '░'.repeat(10 - Math.floor(progress / 10));
            const daysLeft = Math.ceil((new Date(goal.deadline) - new Date()) / (1000 * 60 * 60 * 24));
            
            message += `🎯 *${goal.name}*\n`;
            message += `${progressBar} *${progress}%*\n`;
            message += `💰 ${formatCurrency(goal.current_amount)} / ${formatCurrency(goal.target_amount)}\n`;
            message += `📅 ${moment(goal.deadline).format('DD.MM.YYYY')}\n`;
            message += daysLeft > 0 ? `⏳ Осталось *${daysLeft}* дней\n\n` : '📌 *Срок истек*\n\n';
        });
        
        await ctx.reply(message, { parse_mode: 'Markdown', ...goalsMenu });
    } catch (error) {
        logger.error('Список целей error:', error);
        await ctx.reply('❌ Ошибка загрузки целей', goalsMenu);
    }
});

// Пополнение цели
bot.action('fund_goal_menu', async (ctx) => {
    try {
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals WHERE is_completed = FALSE ORDER BY name'
        );
        
        if (goals.length === 0) {
            await ctx.reply('Нет целей для пополнения.', goalsMenu);
            return;
        }
        
        const buttons = goals.map(goal => [
            Markup.button.callback(`💰 ${goal.name}`, `select_goal_${goal.id}`)
        ]);
        
        buttons.push([Markup.button.callback('🔙 Назад', 'back_to_goals')]);
        
        await ctx.editMessageText(
            'Выберите цель для пополнения:',
            Markup.inlineKeyboard(buttons)
        );
    } catch (error) {
        logger.error('Пополнение цели error:', error);
        await ctx.reply('❌ Ошибка при загрузке целей', goalsMenu);
    }
});

// Завершение цели
bot.action('complete_goal_menu', async (ctx) => {
    try {
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals WHERE is_completed = FALSE ORDER BY name'
        );
        
        if (goals.length === 0) {
            await ctx.reply('Нет целей для завершения.', goalsMenu);
            return;
        }
        
        const buttons = goals.map(goal => [
            Markup.button.callback(`✅ ${goal.name}`, `complete_goal_${goal.id}`)
        ]);
        
        buttons.push([Markup.button.callback('🔙 Назад', 'back_to_goals')]);
        
        await ctx.editMessageText(
            'Выберите цель для завершения:',
            Markup.inlineKeyboard(buttons)
        );
    } catch (error) {
        logger.error('Завершение цели error:', error);
        await ctx.reply('❌ Ошибка при загрузке целей', goalsMenu);
    }
});

// Удаление цели
bot.action('delete_goal_menu', async (ctx) => {
    try {
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals ORDER BY name'
        );
        
        if (goals.length === 0) {
            await ctx.reply('Нет целей для удаления.', goalsMenu);
            return;
        }
        
        const buttons = goals.map(goal => [
            Markup.button.callback(`🗑️ ${goal.name}`, `delete_goal_${goal.id}`)
        ]);
        
        buttons.push([Markup.button.callback('🔙 Назад', 'back_to_goals')]);
        
        await ctx.editMessageText(
            'Выберите цель для удаления:',
            Markup.inlineKeyboard(buttons)
        );
    } catch (error) {
        logger.error('Удаление цели error:', error);
        await ctx.reply('❌ Ошибка при загрузке целей', goalsMenu);
    }
});

// Удаление платежа
bot.action('delete_payment_menu', async (ctx) => {
    try {
        const [payments] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY name'
        );
        
        if (payments.length === 0) {
            await ctx.reply('Нет платежей для удаления.', paymentsMenu);
            return;
        }
        
        const buttons = payments.map(payment => [
            Markup.button.callback(`🗑️ ${payment.name}`, `delete_payment_${payment.id}`)
        ]);
        
        buttons.push([Markup.button.callback('🔙 Назад', 'back_to_payments')]);
        
        await ctx.editMessageText(
            'Выберите платеж для удаления:',
            Markup.inlineKeyboard(buttons)
        );
    } catch (error) {
        logger.error('Удаление платежа error:', error);
        await ctx.reply('❌ Ошибка при загрузке платежей', paymentsMenu);
    }
});

// Удаление расхода
bot.action('delete_expense_menu', async (ctx) => {
    try {
        const [expenses] = await pool.execute(
            'SELECT * FROM expenses ORDER BY created_at DESC LIMIT 10'
        );
        
        if (expenses.length === 0) {
            await ctx.reply('Нет расходов для удаления.', expensesMenu);
            return;
        }
        
        const buttons = expenses.map(exp => [
            Markup.button.callback(`🗑️ ${exp.category} - ${formatCurrency(exp.amount)}`, `delete_expense_${exp.id}`)
        ]);
        
        buttons.push([Markup.button.callback('🔙 Назад', 'back_to_expenses')]);
        
        await ctx.editMessageText(
            'Выберите расход для удаления:',
            Markup.inlineKeyboard(buttons)
        );
    } catch (error) {
        logger.error('Удаление расхода error:', error);
        await ctx.reply('❌ Ошибка при загрузке расходов', expensesMenu);
    }
});

// Обработка удаления расхода
bot.action(/delete_expense_(\d+)/, async (ctx) => {
    const expenseId = ctx.match[1];
    
    try {
        const [expense] = await pool.execute(
            'SELECT * FROM expenses WHERE id = ?',
            [expenseId]
        );
        
        if (expense.length === 0) {
            return ctx.reply('❌ Расход не найден', expensesMenu);
        }
        
        // Возвращаем деньги в бюджет
        await pool.execute(
            'UPDATE family_budget SET current_balance = current_balance + ? WHERE id = 1',
            [expense[0].amount]
        );
        
        // Удаляем расход
        await pool.execute(
            'DELETE FROM expenses WHERE id = ?',
            [expenseId]
        );
        
        // Логируем
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [ctx.from.id, 'expense_deleted', `Удален расход: ${expense[0].category} - ${expense[0].description || ''}`, expense[0].amount]
        );
        
        await ctx.reply('✅ Расход удален! Деньги возвращены в бюджет.', expensesMenu);
    } catch (error) {
        logger.error('Удаление расхода error:', error);
        await ctx.reply('❌ Ошибка при удалении расхода', expensesMenu);
    }
});

// Обработка удаления платежа
bot.action(/delete_payment_(\d+)/, async (ctx) => {
    const paymentId = ctx.match[1];
    
    try {
        await pool.execute(
            'DELETE FROM payment_schedule WHERE id = ?',
            [paymentId]
        );
        
        await ctx.reply('✅ Платеж удален!', paymentsMenu);
    } catch (error) {
        logger.error('Удаление платежа error:', error);
        await ctx.reply('❌ Ошибка при удалении платежа', paymentsMenu);
    }
});

// Обработка выбора цели для пополнения
bot.action(/select_goal_(\d+)/, async (ctx) => {
    const goalId = ctx.match[1];
    userStates.set(ctx.from.id, { 
        action: 'awaiting_goal_fund_amount',
        goalId: goalId
    });
    
    try {
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals WHERE id = ?',
            [goalId]
        );
        
        if (goals.length > 0) {
            const goal = goals[0];
            await ctx.reply(
                `🎯 *${goal.name}*\n` +
                `💰 Текущая сумма: ${formatCurrency(goal.current_amount)}\n` +
                `🎯 Целевая сумма: ${formatCurrency(goal.target_amount)}\n\n` +
                `Введите сумму для пополнения:`,
                { parse_mode: 'Markdown' }
            );
        }
    } catch (error) {
        logger.error('Выбор цели error:', error);
        await ctx.reply('❌ Ошибка при выборе цели', goalsMenu);
    }
});

// Обработка завершения цели
bot.action(/complete_goal_(\d+)/, async (ctx) => {
    const goalId = ctx.match[1];
    
    try {
        await pool.execute(
            'UPDATE savings_goals SET is_completed = TRUE WHERE id = ?',
            [goalId]
        );
        
        await ctx.reply('✅ Цель завершена!', goalsMenu);
    } catch (error) {
        logger.error('Завершение цели error:', error);
        await ctx.reply('❌ Ошибка при завершении цели', goalsMenu);
    }
});

// Обработка удаления цели
bot.action(/delete_goal_(\d+)/, async (ctx) => {
    const goalId = ctx.match[1];
    
    try {
        await pool.execute(
            'DELETE FROM savings_goals WHERE id = ?',
            [goalId]
        );
        
        await ctx.reply('✅ Цель удалена!', goalsMenu);
    } catch (error) {
        logger.error('Удаление цели error:', error);
        await ctx.reply('❌ Ошибка при удалении цели', goalsMenu);
    }
});

// Обработка дней платежа
for (let day = 1; day <= 31; day++) {
    bot.action(`set_payment_day_${day}`, async (ctx) => {
        const userId = ctx.from.id;
        const state = userStates.get(userId);
        
        if (state?.action === 'awaiting_payment_day') {
            try {
                await pool.execute(
                    'INSERT INTO payment_schedule (name, amount, payment_day, created_by_telegram_id) VALUES (?, ?, ?, ?)',
                    [state.name, state.amount, day, userId]
                );
                
                await pool.execute(
                    'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                    [userId, 'payment_added', `Платеж "${state.name}": ${formatCurrency(state.amount)} (${day} число)`, state.amount]
                );
                
                userStates.delete(userId);
                await ctx.reply(
                    `✅ Платеж добавлен!\n📌 ${state.name}\n💰 ${formatCurrency(state.amount)}\n📅 ${day} число каждого месяца`,
                    mainMenu
                );
            } catch (error) {
                logger.error('Добавление платежа error:', error);
                await ctx.reply('❌ Ошибка при добавлении платежа', mainMenu);
            }
        }
    });
}

// ============ ОБРАБОТКА ТЕКСТОВЫХ СООБЩЕНИЙ ============

bot.on('text', async (ctx) => {
    if (!isAllowedUser(ctx)) return;
    
    const userId = ctx.from.id;
    const text = ctx.message.text.trim();
    const state = userStates.get(userId) || {};
    
    try {
        // Добавление дохода
        if (state.action === 'awaiting_income_amount') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму (например: 15000)');
            }
            
            await pool.execute(
                'UPDATE family_budget SET total_income = total_income + ?, current_balance = current_balance + ? WHERE id = 1',
                [amount, amount]
            );
            
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'income_added', `Доход: ${amount} руб.`, amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(`✅ Добавлено ${formatCurrency(amount)} в бюджет!`, mainMenu);
        }
        
        // Снятие наличных
        else if (state.action === 'awaiting_withdraw_amount') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            const [budget] = await pool.execute(
                'SELECT current_balance FROM family_budget WHERE id = 1'
            );
            
            if (!budget[0] || budget[0].current_balance < amount) {
                return ctx.reply('❌ Недостаточно средств на счету!');
            }
            
            await pool.execute(
                'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
                [amount]
            );
            
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'cash_withdrawn', `Снятие наличных: ${amount} руб.`, amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(`✅ Снято ${formatCurrency(amount)} наличными.`, mainMenu);
        }
        
        // Добавление расхода - сумма
        else if (state.action === 'awaiting_expense_amount') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            // Проверяем баланс
            const [budget] = await pool.execute(
                'SELECT current_balance FROM family_budget WHERE id = 1'
            );
            
            if (!budget[0] || budget[0].current_balance < amount) {
                return ctx.reply('❌ Недостаточно средств на счету!');
            }
            
            // Получаем лимиты для информации
            const [todayExpenses] = await pool.execute(
                'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
            );
            
            const [dailyLimit] = await pool.execute(
                `SELECT amount FROM spending_limits 
                 WHERE limit_type = 'daily' 
                 AND is_active = TRUE 
                 ORDER BY start_date DESC LIMIT 1`
            );
            
            const [monthExpenses] = await pool.execute(
                `SELECT SUM(amount) as total 
                 FROM expenses 
                 WHERE MONTH(expense_date) = MONTH(CURDATE()) 
                 AND YEAR(expense_date) = YEAR(CURDATE())`
            );
            
            const [monthlyLimit] = await pool.execute(
                `SELECT amount FROM spending_limits 
                 WHERE limit_type = 'monthly' 
                 AND is_active = TRUE 
                 ORDER BY start_date DESC LIMIT 1`
            );
            
            const currentDailyTotal = todayExpenses[0]?.total || 0;
            const currentMonthlyTotal = monthExpenses[0]?.total || 0;
            const limitAmount = dailyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.daily;
            const monthlyLimitAmount = monthlyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.monthly;
            
            const newDailyTotal = currentDailyTotal + amount;
            const newMonthlyTotal = currentMonthlyTotal + amount;
            const dailyUsage = limitAmount > 0 ? (newDailyTotal / limitAmount * 100).toFixed(1) : 0;
            const monthlyUsage = monthlyLimitAmount > 0 ? (newMonthlyTotal / monthlyLimitAmount * 100).toFixed(1) : 0;
            
            let warning = '';
            if (dailyUsage >= 100) {
                warning = `\n\n🚨 *Внимание:* Дневной лимит будет превышен на ${formatCurrency(newDailyTotal - limitAmount)} (${dailyUsage}%)`;
            } else if (dailyUsage >= 80) {
                warning = `\n\n⚠️ *Внимание:* Дневной лимит будет использован на ${dailyUsage}%`;
            }
            
            if (monthlyUsage >= 100) {
                warning += `\n🚨 *Внимание:* Месячный лимит будет превышен на ${formatCurrency(newMonthlyTotal - monthlyLimitAmount)} (${monthlyUsage}%)`;
            } else if (monthlyUsage >= 80) {
                warning += `\n⚠️ *Внимание:* Месячный лимит будет использован на ${monthlyUsage}%`;
            }
            
            userStates.set(userId, { 
                action: 'awaiting_expense_description',
                amount: amount,
                category: state.category,
                warning: warning
            });
            
            await ctx.reply(`Сумма: ${formatCurrency(amount)}\nКатегория: ${state.category}${warning}\n\nВведите описание расхода (или "нет" если без описания):`);
        }
        
        // Добавление расхода - описание (ИСПРАВЛЕН ДУБЛЬ!)
        else if (state.action === 'awaiting_expense_description') {
            const { amount, category, warning = '' } = state;
            
            // ВАЖНО: Удаляем списание со счета, так как оно уже было сделано в предыдущем шаге
            // НЕ добавляем снова: await pool.execute('UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1', [amount]);
            
            const description = text.toLowerCase() === 'нет' ? '' : text;
            
            // Добавляем расход в таблицу
            await pool.execute(
                'INSERT INTO expenses (amount, category, description, added_by_telegram_id, expense_date) VALUES (?, ?, ?, ?, CURDATE())',
                [amount, category, description, userId]
            );
            
            // Логируем операцию
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'expense_added', `Расход ${category}: ${description || 'без описания'}`, amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(`✅ Расход добавлен!\n${category}: ${formatCurrency(amount)}\n${description || 'Без описания'}${warning}`, mainMenu);
        }
        
        // Установка дневного лимита
        else if (state.action === 'awaiting_daily_limit') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            // Деактивируем старые дневные лимиты
            await pool.execute(
                'UPDATE spending_limits SET is_active = FALSE WHERE limit_type = ? AND is_active = TRUE',
                ['daily']
            );
            
            // Добавляем новый лимит
            const startDate = new Date().toISOString().split('T')[0];
            await pool.execute(
                'INSERT INTO spending_limits (limit_type, amount, start_date) VALUES (?, ?, ?)',
                ['daily', amount, startDate]
            );
            
            // Логируем операцию
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'limit_set', 'Установлен дневной лимит', amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(`✅ Дневной лимит установлен: ${formatCurrency(amount)}`, mainMenu);
        }
        
        // Установка месячного лимита
        else if (state.action === 'awaiting_monthly_limit') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            // Деактивируем старые месячные лимиты
            await pool.execute(
                'UPDATE spending_limits SET is_active = FALSE WHERE limit_type = ? AND is_active = TRUE',
                ['monthly']
            );
            
            // Добавляем новый лимит
            const startDate = new Date().toISOString().split('T')[0].slice(0, 7) + '-01';
            await pool.execute(
                'INSERT INTO spending_limits (limit_type, amount, start_date) VALUES (?, ?, ?)',
                ['monthly', amount, startDate]
            );
            
            // Логируем операцию
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'limit_set', 'Установлен месячный лимит', amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(`✅ Месячный лимит установлен: ${formatCurrency(amount)}`, mainMenu);
        }
        
        // Добавление платежа - название
        else if (state.action === 'awaiting_payment_name') {
            if (text.length < 2 || text.length > 50) {
                return ctx.reply('❌ Название должно быть от 2 до 50 символов');
            }
            
            userStates.set(userId, { 
                action: 'awaiting_payment_amount',
                name: text 
            });
            
            await ctx.reply(`Название: "${text}"\n\nВведите сумму платежа:`);
        }
        
        // Добавление платежа - сумма
        else if (state.action === 'awaiting_payment_amount') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            userStates.set(userId, { 
                action: 'awaiting_payment_day',
                name: state.name,
                amount: amount 
            });
            
            const dayButtons = [];
            for (let i = 1; i <= 31; i += 5) {
                const row = [];
                for (let j = i; j < i + 5 && j <= 31; j++) {
                    row.push(Markup.button.callback(j.toString(), `set_payment_day_${j}`));
                }
                dayButtons.push(row);
            }
            dayButtons.push([Markup.button.callback('🔙 Отмена', 'back_to_payments')]);
            
            await ctx.reply(
                `Платеж: "${state.name}"\nСумма: ${formatCurrency(amount)}\n\nВыберите день месяца (1-31):`,
                Markup.inlineKeyboard(dayButtons)
            );
        }
        
        // Добавление цели - название
        else if (state.action === 'awaiting_goal_name') {
            if (text.length < 2 || text.length > 50) {
                return ctx.reply('❌ Название должно быть от 2 до 50 символов');
            }
            
            userStates.set(userId, { 
                action: 'awaiting_goal_amount',
                name: text 
            });
            
            await ctx.reply(`Цель: "${text}"\n\nВведите целевую сумму:`);
        }
        
        // Добавление цели - сумма
        else if (state.action === 'awaiting_goal_amount') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            userStates.set(userId, { 
                action: 'awaiting_goal_deadline',
                name: state.name,
                target_amount: amount 
            });
            
            await ctx.reply(
                `Цель: "${state.name}"\nСумма: ${formatCurrency(amount)}\n\nВведите дату цели (в формате ДД.ММ.ГГГГ, например: 31.12.2024):`
            );
        }
        
        // Добавление цели - дата
        else if (state.action === 'awaiting_goal_deadline') {
            const { name, target_amount } = state;
            const deadline = moment(text, 'DD.MM.YYYY', true);
            
            if (!deadline.isValid()) {
                return ctx.reply('❌ Введите дату в формате ДД.ММ.ГГГГ (например: 31.12.2024)');
            }
            
            if (deadline.isBefore(moment(), 'day')) {
                return ctx.reply('❌ Дата должна быть в будущем');
            }
            
            await pool.execute(
                'INSERT INTO savings_goals (name, target_amount, deadline, created_by_telegram_id) VALUES (?, ?, ?, ?)',
                [name, target_amount, deadline.format('YYYY-MM-DD'), userId]
            );
            
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'goal_added', `Цель "${name}": ${formatCurrency(target_amount)}`, target_amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(
                `✅ Цель добавлена!\n🎯 ${name}\n💰 ${formatCurrency(target_amount)}\n📅 ${text}`,
                mainMenu
            );
        }
        
        // Пополнение цели - сумма
        else if (state.action === 'awaiting_goal_fund_amount') {
            const amount = parseFloat(text.replace(',', '.'));
            
            if (isNaN(amount) || amount <= 0) {
                return ctx.reply('❌ Введите корректную сумму');
            }
            
            const goalId = state.goalId;
            
            // Проверяем баланс
            const [budget] = await pool.execute(
                'SELECT current_balance FROM family_budget WHERE id = 1'
            );
            
            if (!budget[0] || budget[0].current_balance < amount) {
                return ctx.reply('❌ Недостаточно средств на счету!');
            }
            
            // Получаем информацию о цели
            const [goals] = await pool.execute(
                'SELECT * FROM savings_goals WHERE id = ?',
                [goalId]
            );
            
            if (goals.length === 0) {
                return ctx.reply('❌ Цель не найдена!');
            }
            
            const goal = goals[0];
            
            // Проверяем, не превысим ли целевую сумму
            if (goal.current_amount + amount > goal.target_amount) {
                return ctx.reply(`❌ Превышена целевая сумма! Максимум можно добавить: ${formatCurrency(goal.target_amount - goal.current_amount)}`);
            }
            
            // Списываем с общего бюджета
            await pool.execute(
                'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
                [amount]
            );
            
            // Пополняем цель
            await pool.execute(
                'UPDATE savings_goals SET current_amount = current_amount + ? WHERE id = ?',
                [amount, goalId]
            );
            
            // Проверяем, достигнута ли цель
            const [updatedGoal] = await pool.execute(
                'SELECT current_amount, target_amount FROM savings_goals WHERE id = ?',
                [goalId]
            );
            
            if (updatedGoal[0].current_amount >= updatedGoal[0].target_amount) {
                await pool.execute(
                    'UPDATE savings_goals SET is_completed = TRUE WHERE id = ?',
                    [goalId]
                );
            }
            
            await pool.execute(
                'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                [userId, 'goal_funded', `Пополнение цели "${goal.name}": ${formatCurrency(amount)}`, amount]
            );
            
            userStates.delete(userId);
            await ctx.reply(
                `✅ Цель пополнена на ${formatCurrency(amount)}!\n` +
                `🎯 ${goal.name}\n` +
                `💰 Текущая сумма: ${formatCurrency(updatedGoal[0].current_amount)} / ${formatCurrency(goal.target_amount)}`,
                mainMenu
            );
        }
        
        // Если не в состоянии диалога
        else {
            await ctx.reply('Главное меню:', mainMenu);
        }
        
    } catch (error) {
        logger.error('Обработка сообщения error:', error);
        await ctx.reply('❌ Произошла ошибка. Попробуйте еще раз.', mainMenu);
        userStates.delete(userId);
    }
});

// Уведомления о платежах
cron.schedule('0 9 * * *', async () => {
    try {
        const today = new Date();
        const currentDay = today.getDate();
        
        // Уведомления за 7 дней
        const targetDay7 = (currentDay + 7);
        let day7 = targetDay7;
        
        // Уведомления за 3 дня
        const targetDay3 = (currentDay + 3);
        let day3 = targetDay3;
        
        const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
        
        if (day7 > lastDayOfMonth) {
            day7 = day7 - lastDayOfMonth;
        }
        
        if (day3 > lastDayOfMonth) {
            day3 = day3 - lastDayOfMonth;
        }
        
        const [payments7] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE payment_day = ? AND is_active = TRUE',
            [day7]
        );
        
        const [payments3] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE payment_day = ? AND is_active = TRUE',
            [day3]
        );
        
        // Отправляем уведомления
        for (const userId of CONFIG.ALLOWED_USERS) {
            let message = '';
            
            if (payments7.length > 0) {
                message += '🔔 *ЧЕРЕЗ 7 ДНЕЙ ПЛАТЕЖИ:*\n';
                payments7.forEach(payment => {
                    message += `📌 ${payment.name}: ${formatCurrency(payment.amount)}\n`;
                });
                message += '\n';
            }
            
            if (payments3.length > 0) {
                message += '🔔 *ЧЕРЕЗ 3 ДНЯ ПЛАТЕЖИ:*\n';
                payments3.forEach(payment => {
                    message += `📌 ${payment.name}: ${formatCurrency(payment.amount)}\n`;
                });
            }
            
            if (message) {
                try {
                    await bot.telegram.sendMessage(userId, message, { parse_mode: 'Markdown' });
                } catch (error) {
                    logger.error(`Ошибка отправки уведомления пользователю ${userId}:`, error);
                }
            }
        }
        
    } catch (error) {
        logger.error('Планировщик уведомлений error:', error);
    }
});

// Уведомления о лимитах (каждый день в 20:00)
cron.schedule('0 20 * * *', async () => {
    try {
        // Получаем текущие лимиты и расходы
        const [todayExpenses] = await pool.execute(
            'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
        );
        
        const [dailyLimit] = await pool.execute(
            `SELECT amount FROM spending_limits 
             WHERE limit_type = 'daily' 
             AND is_active = TRUE 
             ORDER BY start_date DESC LIMIT 1`
        );
        
        const [monthExpenses] = await pool.execute(
            `SELECT SUM(amount) as total 
             FROM expenses 
             WHERE MONTH(expense_date) = MONTH(CURDATE()) 
             AND YEAR(expense_date) = YEAR(CURDATE())`
        );
        
        const [monthlyLimit] = await pool.execute(
            `SELECT amount FROM spending_limits 
             WHERE limit_type = 'monthly' 
             AND is_active = TRUE 
             ORDER BY start_date DESC LIMIT 1`
        );
        
        const todayTotal = todayExpenses[0]?.total || 0;
        const monthTotal = monthExpenses[0]?.total || 0;
        const dailyLimitAmount = dailyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.daily;
        const monthlyLimitAmount = monthlyLimit[0]?.amount || CONFIG.DEFAULT_LIMITS.monthly;
        
        const dailyUsage = dailyLimitAmount > 0 ? (todayTotal / dailyLimitAmount * 100).toFixed(1) : 0;
        const monthlyUsage = monthlyLimitAmount > 0 ? (monthTotal / monthlyLimitAmount * 100).toFixed(1) : 0;
        
        // Отправляем уведомления если использование более 70%
        if (dailyUsage >= 70 || monthlyUsage >= 70) {
            for (const userId of CONFIG.ALLOWED_USERS) {
                let message = `📊 *СВОДКА ПО ЛИМИТАМ*\n\n`;
                
                if (dailyUsage >= 100) {
                    message += `🚨 *ДНЕВНОЙ ЛИМИТ ПРЕВЫШЕН!*\n`;
                    message += `📅 Сегодня потрачено: ${formatCurrency(todayTotal)}\n`;
                    message += `🎯 Дневной лимит: ${formatCurrency(dailyLimitAmount)}\n`;
                    message += `📊 Превышение: ${formatCurrency(todayTotal - dailyLimitAmount)}\n\n`;
                } else if (dailyUsage >= 80) {
                    message += `⚠️ *ВНИМАНИЕ: ДНЕВНОЙ ЛИМИТ ПОЧТИ ИСЧЕРПАН*\n`;
                    message += `📅 Сегодня потрачено: ${formatCurrency(todayTotal)}\n`;
                    message += `🎯 Дневной лимит: ${formatCurrency(dailyLimitAmount)}\n`;
                    message += `💡 Осталось: ${formatCurrency(dailyLimitAmount - todayTotal)}\n`;
                    message += `📊 Использовано: ${dailyUsage}%\n\n`;
                } else if (dailyUsage >= 70) {
                    message += `ℹ️ *ИНФОРМАЦИЯ О ДНЕВНОМ ЛИМИТЕ*\n`;
                    message += `📅 Сегодня потрачено: ${formatCurrency(todayTotal)}\n`;
                    message += `🎯 Дневной лимит: ${formatCurrency(dailyLimitAmount)}\n`;
                    message += `💡 Осталось: ${formatCurrency(dailyLimitAmount - todayTotal)}\n`;
                    message += `📊 Использовано: ${dailyUsage}%\n\n`;
                }
                
                if (monthlyUsage >= 100) {
                    message += `🚨 *МЕСЯЧНЫЙ ЛИМИТ ПРЕВЫШЕН!*\n`;
                    message += `📆 В месяце потрачено: ${formatCurrency(monthTotal)}\n`;
                    message += `🎯 Месячный лимит: ${formatCurrency(monthlyLimitAmount)}\n`;
                    message += `📊 Превышение: ${formatCurrency(monthTotal - monthlyLimitAmount)}\n`;
                } else if (monthlyUsage >= 80) {
                    message += `⚠️ *ВНИМАНИЕ: МЕСЯЧНЫЙ ЛИМИТ ПОЧТИ ИСЧЕРПАН*\n`;
                    message += `📆 В месяце потрачено: ${formatCurrency(monthTotal)}\n`;
                    message += `🎯 Месячный лимит: ${formatCurrency(monthlyLimitAmount)}\n`;
                    message += `💡 Осталось: ${formatCurrency(monthlyLimitAmount - monthTotal)}\n`;
                    message += `📊 Использовано: ${monthlyUsage}%`;
                } else if (monthlyUsage >= 70) {
                    message += `ℹ️ *ИНФОРМАЦИЯ О МЕСЯЧНОМ ЛИМИТЕ*\n`;
                    message += `📆 В месяце потрачено: ${formatCurrency(monthTotal)}\n`;
                    message += `🎯 Месячный лимит: ${formatCurrency(monthlyLimitAmount)}\n`;
                    message += `💡 Осталось: ${formatCurrency(monthlyLimitAmount - monthTotal)}\n`;
                    message += `📊 Использовано: ${monthlyUsage}%`;
                }
                
                if (message.length > 30) {
                    try {
                        await bot.telegram.sendMessage(userId, message, { parse_mode: 'Markdown' });
                    } catch (error) {
                        logger.error(`Ошибка отправки уведомления о лимитах пользователю ${userId}:`, error);
                    }
                }
            }
        }
        
    } catch (error) {
        logger.error('Планировщик уведомлений о лимитах error:', error);
    }
});

// ============ ЗАПУСК ПРИЛОЖЕНИЯ ============

// Запуск Express сервера
app.listen(PORT, () => {
    console.log(`🚀 Приложение запущено!`);
    console.log(`🌐 Веб-дашборд: http://localhost:${PORT}`);
    console.log(`📊 API: http://localhost:${PORT}/api/stats`);
    console.log(`📊 Тестовые данные: POST http://localhost:${PORT}/api/add-test-data`);
    console.log(`🤖 Telegram бот запущен`);
    console.log(`👥 Пользователи: ${CONFIG.ALLOWED_USERS.join(', ')}`);
    console.log(`🎯 Лимиты: Дневной ${CONFIG.DEFAULT_LIMITS.daily}, Месячный ${CONFIG.DEFAULT_LIMITS.monthly}`);
});

// Запуск Telegram бота
bot.launch()
    .then(() => {
        console.log('✅ Telegram бот успешно запущен!');
    })
    .catch(err => {
        console.error('❌ Ошибка запуска Telegram бота:', err.message);
        console.log('⚠️  Запускаем только веб-сервер...');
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