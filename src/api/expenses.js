import { formatCurrency, getLimitStatus } from '../utils/index.js';
import { CONFIG } from '../../config.js';

export async function addExpense(req, res, pool) {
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
        
        // ТОЛЬКО ОДИН РАЗ списываем со счета!
        await connection.execute(
            'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
            [amountNum]
        );
        
        // ТОЛЬКО ОДИН РАЗ сохраняем расход
        await connection.execute(
            'INSERT INTO expenses (amount, category, description, added_by_telegram_id, expense_date) VALUES (?, ?, ?, ?, CURDATE())',
            [amountNum, category, description || '', 0]
        );
        
        // Логируем операцию
        const cleanCategory = category.replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'expense_web', `Расход через веб: ${cleanCategory}${description ? ' - ' + description : ''}`, amountNum]
        );
        
        await connection.commit();
        
        res.json({ 
            success: true, 
            message: '✅ Расход успешно добавлен'
        });
        
    } catch (error) {
        if (connection) await connection.rollback();
        logger.error('Add Expense API Error:', error);
        res.status(500).json({ success: false, error: error.message });
    } finally {
        if (connection) connection.release();
    }
}

export default {
    addExpense
};