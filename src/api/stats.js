import moment from 'moment';
import { formatCurrency, getLimitStatus } from '../utils/index.js';
import { CONFIG } from '../../config.js';

export async function getStats(req, res, pool) {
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
        console.error('API Stats Error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message,
            stack: error.stack
        });
    }
}

export async function getPeriodStats(req, res, pool) {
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
        console.error('Period API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export default {
    getStats,
    getPeriodStats
};