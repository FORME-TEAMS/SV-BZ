import { formatCurrency, getLimitStatus } from '../utils/index.js';
import { CONFIG } from '../../config.js';

export async function setLimit(req, res, pool) {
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
        console.error('Set Limit API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function getLimits(req, res, pool) {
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
        console.error('Limits API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export default {
    setLimit,
    getLimits
};