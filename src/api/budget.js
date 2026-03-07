import { formatCurrency } from '../utils/index.js';

export async function getBudget(req, res, pool) {
    try {
        const [budget] = await pool.execute(
            'SELECT * FROM family_budget WHERE id = 1'
        );
        
        if (budget.length === 0) {
            return res.status(404).json({ error: 'Бюджет не найден' });
        }
        
        res.json({
            success: true,
            data: budget[0]
        });
    } catch (error) {
        console.error('Get budget error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function addIncome(req, res, pool) {
    try {
        const { amount, description } = req.body;
        
        if (!amount) {
            return res.status(400).json({ error: 'Укажите сумму' });
        }
        
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        await pool.execute(
            'UPDATE family_budget SET total_income = total_income + ?, current_balance = current_balance + ? WHERE id = 1',
            [amountNum, amountNum]
        );
        
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'income_added', description || 'Доход через API', amountNum]
        );
        
        res.json({
            success: true,
            message: `Доход добавлен: ${formatCurrency(amountNum)}`
        });
    } catch (error) {
        console.error('Add income error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function withdrawCash(req, res, pool) {
    try {
        const { amount, description } = req.body;
        
        if (!amount) {
            return res.status(400).json({ error: 'Укажите сумму' });
        }
        
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        // Проверяем баланс
        const [budget] = await pool.execute(
            'SELECT current_balance FROM family_budget WHERE id = 1'
        );
        
        if (budget[0].current_balance < amountNum) {
            return res.status(400).json({ error: 'Недостаточно средств на счету' });
        }
        
        await pool.execute(
            'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
            [amountNum]
        );
        
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'cash_withdrawn', description || 'Снятие наличных через API', amountNum]
        );
        
        res.json({
            success: true,
            message: `Снято наличных: ${formatCurrency(amountNum)}`
        });
    } catch (error) {
        console.error('Withdraw cash error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function getOperations(req, res, pool) {
    try {
        const { limit = 50, offset = 0 } = req.query;
        
        const [operations] = await pool.execute(
            'SELECT * FROM operations_log ORDER BY created_at DESC LIMIT ? OFFSET ?',
            [parseInt(limit), parseInt(offset)]
        );
        
        res.json({
            success: true,
            data: operations
        });
    } catch (error) {
        console.error('Get operations error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function getRecentOperations(req, res, pool) {
    try {
        const [operations] = await pool.execute(
            'SELECT * FROM operations_log ORDER BY created_at DESC LIMIT 10'
        );
        
        res.json({
            success: true,
            data: operations
        });
    } catch (error) {
        console.error('Get recent operations error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export default {
    getBudget,
    addIncome,
    withdrawCash,
    getOperations,
    getRecentOperations
};