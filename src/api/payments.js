import moment from 'moment';
import { formatCurrency } from '../utils/index.js';

export async function getPayments(req, res, pool) {
    try {
        const { active } = req.query;
        
        let query = 'SELECT * FROM payment_schedule';
        let params = [];
        
        if (active !== undefined) {
            query += ' WHERE is_active = ?';
            params.push(active === 'true' ? 1 : 0);
        }
        
        query += ' ORDER BY payment_day';
        
        const [payments] = await pool.execute(query, params);
        
        res.json({
            success: true,
            data: payments
        });
    } catch (error) {
        console.error('Get payments error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function getActivePayments(req, res, pool) {
    return getPayments({ ...req, query: { active: 'true' } }, res, pool);
}

export async function getUpcomingPayments(req, res, pool) {
    try {
        const today = new Date();
        const currentDay = today.getDate();
        const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
        
        // Получаем все активные платежи
        const [payments] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY payment_day'
        );
        
        // Добавляем информацию о днях до платежа
        const paymentsWithDaysLeft = payments.map(payment => {
            let daysLeft = payment.payment_day - currentDay;
            
            if (daysLeft < 0) {
                daysLeft = payment.payment_day + (lastDayOfMonth - currentDay);
            }
            
            return {
                ...payment,
                days_left: daysLeft,
                is_today: daysLeft === 0
            };
        });
        
        // Сортируем по дням до платежа
        paymentsWithDaysLeft.sort((a, b) => a.days_left - b.days_left);
        
        res.json({
            success: true,
            data: paymentsWithDaysLeft
        });
    } catch (error) {
        console.error('Get upcoming payments error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function getPaymentById(req, res, pool) {
    try {
        const { id } = req.params;
        
        const [payments] = await pool.execute(
            'SELECT * FROM payment_schedule WHERE id = ?',
            [id]
        );
        
        if (payments.length === 0) {
            return res.status(404).json({ error: 'Платеж не найден' });
        }
        
        res.json({
            success: true,
            data: payments[0]
        });
    } catch (error) {
        console.error('Get payment by id error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function createPayment(req, res, pool) {
    try {
        const { name, amount, payment_day } = req.body;
        
        if (!name || !amount || !payment_day) {
            return res.status(400).json({ error: 'Укажите название, сумму и день платежа' });
        }
        
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        const dayNum = parseInt(payment_day);
        if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
            return res.status(400).json({ error: 'День платежа должен быть от 1 до 31' });
        }
        
        const [result] = await pool.execute(
            'INSERT INTO payment_schedule (name, amount, payment_day, created_by_telegram_id) VALUES (?, ?, ?, ?)',
            [name, amountNum, dayNum, 0]
        );
        
        // Логируем
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'payment_added', `Платеж добавлен: ${name}`, amountNum]
        );
        
        res.status(201).json({
            success: true,
            message: 'Платеж создан',
            payment_id: result.insertId
        });
    } catch (error) {
        console.error('Create payment error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function updatePayment(req, res, pool) {
    try {
        const { id } = req.params;
        const { name, amount, payment_day, is_active } = req.body;
        
        const updates = [];
        const params = [];
        
        if (name !== undefined) {
            updates.push('name = ?');
            params.push(name);
        }
        
        if (amount !== undefined) {
            const amountNum = parseFloat(amount);
            if (isNaN(amountNum) || amountNum <= 0) {
                return res.status(400).json({ error: 'Введите корректную сумму' });
            }
            updates.push('amount = ?');
            params.push(amountNum);
        }
        
        if (payment_day !== undefined) {
            const dayNum = parseInt(payment_day);
            if (isNaN(dayNum) || dayNum < 1 || dayNum > 31) {
                return res.status(400).json({ error: 'День платежа должен быть от 1 до 31' });
            }
            updates.push('payment_day = ?');
            params.push(dayNum);
        }
        
        if (is_active !== undefined) {
            updates.push('is_active = ?');
            params.push(is_active ? 1 : 0);
        }
        
        if (updates.length === 0) {
            return res.status(400).json({ error: 'Нет данных для обновления' });
        }
        
        params.push(id);
        
        const query = `UPDATE payment_schedule SET ${updates.join(', ')} WHERE id = ?`;
        
        const [result] = await pool.execute(query, params);
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Платеж не найдена' });
        }
        
        res.json({
            success: true,
            message: 'Платеж обновлен'
        });
    } catch (error) {
        console.error('Update payment error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function deletePayment(req, res, pool) {
    try {
        const { id } = req.params;
        
        const [result] = await pool.execute(
            'DELETE FROM payment_schedule WHERE id = ?',
            [id]
        );
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Платеж не найден' });
        }
        
        res.json({
            success: true,
            message: 'Платеж удален'
        });
    } catch (error) {
        console.error('Delete payment error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function togglePayment(req, res, pool) {
    try {
        const { id } = req.params;
        
        // Получаем текущее состояние
        const [payments] = await pool.execute(
            'SELECT is_active FROM payment_schedule WHERE id = ?',
            [id]
        );
        
        if (payments.length === 0) {
            return res.status(404).json({ error: 'Платеж не найден' });
        }
        
        const newState = payments[0].is_active ? 0 : 1;
        
        const [result] = await pool.execute(
            'UPDATE payment_schedule SET is_active = ? WHERE id = ?',
            [newState, id]
        );
        
        const statusText = newState ? 'активирован' : 'деактивирован';
        
        res.json({
            success: true,
            message: `Платеж ${statusText}`
        });
    } catch (error) {
        console.error('Toggle payment error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export default {
    getPayments,
    getActivePayments,
    getUpcomingPayments,
    getPaymentById,
    createPayment,
    updatePayment,
    deletePayment,
    togglePayment
};