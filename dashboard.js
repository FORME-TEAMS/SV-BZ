import express from 'express';
import mysql from 'mysql2/promise';
import moment from 'moment';
import { CONFIG } from './config.js';

const app = express();
const PORT = process.env.PORT || 3000;

// Подключение к БД
const pool = mysql.createPool(CONFIG.DATABASE);

// Middleware
app.use(express.json());
app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));

// ============ API ЭНДПОИНТЫ ============

// 1. Общая статистика
app.get('/api/stats', async (req, res) => {
    try {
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
        
        // Последние операции
        const [recentOperations] = await pool.execute(
            `SELECT * FROM operations_log 
             ORDER BY created_at DESC 
             LIMIT 20`
        );
        
        // Последние расходы
        const [recentExpenses] = await pool.execute(
            `SELECT * FROM expenses 
             ORDER BY created_at DESC 
             LIMIT 10`
        );
        
        res.json({
            success: true,
            data: {
                budget: budget[0] || { total_income: 0, current_balance: 0 },
                expenses: {
                    today: todayExpenses[0]?.total || 0,
                    month: monthExpenses[0]?.total || 0,
                    categories: categories,
                    daily: dailyExpenses
                },
                goals: activeGoals,
                payments: activePayments,
                recent: {
                    operations: recentOperations,
                    expenses: recentExpenses
                }
            }
        });
        
    } catch (error) {
        console.error('API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 2. Статистика за период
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
        
        // Все расходы за период
        const [allExpenses] = await pool.execute(
            `SELECT * FROM expenses 
             WHERE expense_date BETWEEN ? AND ?
             ORDER BY expense_date DESC`,
            [start, end]
        );
        
        res.json({
            success: true,
            data: {
                period: { start, end },
                total: periodExpenses.reduce((sum, item) => sum + (item.total || 0), 0),
                categories: periodExpenses,
                daily: dailyExpenses,
                all: allExpenses
            }
        });
        
    } catch (error) {
        console.error('Period API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// 3. Экспорт данных
app.get('/api/export', async (req, res) => {
    try {
        const { format = 'json' } = req.query;
        
        const [expenses] = await pool.execute(
            'SELECT * FROM expenses ORDER BY expense_date DESC'
        );
        
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals ORDER BY created_at DESC'
        );
        
        const [payments] = await pool.execute(
            'SELECT * FROM payment_schedule ORDER BY payment_day'
        );
        
        const [operations] = await pool.execute(
            'SELECT * FROM operations_log ORDER BY created_at DESC'
        );
        
        if (format === 'csv') {
            // Конвертируем в CSV
            const expensesCsv = convertToCSV(expenses);
            const goalsCsv = convertToCSV(goals);
            
            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', 'attachment; filename=finance_export.csv');
            res.send(expensesCsv);
        } else {
            res.json({
                success: true,
                data: {
                    expenses,
                    goals,
                    payments,
                    operations
                }
            });
        }
        
    } catch (error) {
        console.error('Export API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Вспомогательная функция для CSV
function convertToCSV(data) {
    if (data.length === 0) return '';
    
    const headers = Object.keys(data[0]);
    const csvRows = [];
    
    csvRows.push(headers.join(','));
    
    for (const row of data) {
        const values = headers.map(header => {
            const value = row[header];
            return typeof value === 'string' ? `"${value.replace(/"/g, '""')}"` : value;
        });
        csvRows.push(values.join(','));
    }
    
    return csvRows.join('\n');
}

// 4. Добавление операции через API
app.post('/api/add-expense', async (req, res) => {
    try {
        const { amount, category, description } = req.body;
        
        if (!amount || !category) {
            return res.status(400).json({ error: 'Укажите amount и category' });
        }
        
        // Проверяем баланс
        const [budget] = await pool.execute(
            'SELECT current_balance FROM family_budget WHERE id = 1'
        );
        
        if (budget[0].current_balance < amount) {
            return res.status(400).json({ error: 'Недостаточно средств' });
        }
        
        // Списываем со счета
        await pool.execute(
            'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
            [amount]
        );
        
        // Сохраняем расход
        await pool.execute(
            'INSERT INTO expenses (amount, category, description, added_by_telegram_id) VALUES (?, ?, ?, ?)',
            [amount, category, description || '', 0]
        );
        
        // Логируем
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'expense_web', `${category}: ${description || 'без описания'}`, amount]
        );
        
        res.json({ success: true, message: 'Расход добавлен' });
        
    } catch (error) {
        console.error('Add Expense API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Главная страница
app.get('/', (req, res) => {
    res.sendFile('index.html', { root: 'public' });
});

// Страница настроек
app.get('/settings', (req, res) => {
    res.sendFile('settings.html', { root: 'public' });
});

// Запуск сервера
app.listen(PORT, () => {
    console.log(`📊 Дашборд запущен: http://localhost:${PORT}`);
    console.log(`📊 API доступен: http://localhost:${PORT}/api/stats`);
});