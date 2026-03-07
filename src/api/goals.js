import moment from 'moment';
import { formatCurrency } from '../utils/index.js';

export async function getGoals(req, res, pool) {
    try {
        const { status } = req.query; // 'active', 'completed', or undefined for all
        
        let query = 'SELECT * FROM savings_goals';
        let params = [];
        
        if (status === 'active') {
            query += ' WHERE is_completed = FALSE';
        } else if (status === 'completed') {
            query += ' WHERE is_completed = TRUE';
        }
        
        query += ' ORDER BY created_at DESC';
        
        const [goals] = await pool.execute(query, params);
        
        // Добавляем прогресс
        const goalsWithProgress = goals.map(goal => ({
            ...goal,
            progress: goal.target_amount > 0 ? (goal.current_amount / goal.target_amount * 100).toFixed(1) : 0,
            days_left: Math.max(0, Math.ceil((new Date(goal.deadline) - new Date()) / (1000 * 60 * 60 * 24)))
        }));
        
        res.json({
            success: true,
            data: goalsWithProgress
        });
    } catch (error) {
        console.error('Get goals error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function getActiveGoals(req, res, pool) {
    return getGoals({ ...req, query: { status: 'active' } }, res, pool);
}

export async function getCompletedGoals(req, res, pool) {
    return getGoals({ ...req, query: { status: 'completed' } }, res, pool);
}

export async function getGoalById(req, res, pool) {
    try {
        const { id } = req.params;
        
        const [goals] = await pool.execute(
            'SELECT * FROM savings_goals WHERE id = ?',
            [id]
        );
        
        if (goals.length === 0) {
            return res.status(404).json({ error: 'Цель не найдена' });
        }
        
        const goal = goals[0];
        const progress = goal.target_amount > 0 ? (goal.current_amount / goal.target_amount * 100).toFixed(1) : 0;
        const daysLeft = Math.max(0, Math.ceil((new Date(goal.deadline) - new Date()) / (1000 * 60 * 60 * 24)));
        
        res.json({
            success: true,
            data: {
                ...goal,
                progress,
                days_left: daysLeft
            }
        });
    } catch (error) {
        console.error('Get goal by id error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function createGoal(req, res, pool) {
    try {
        const { name, target_amount, deadline } = req.body;
        
        if (!name || !target_amount || !deadline) {
            return res.status(400).json({ error: 'Укажите название, сумму и дату цели' });
        }
        
        const amountNum = parseFloat(target_amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        const deadlineDate = moment(deadline, 'YYYY-MM-DD', true);
        if (!deadlineDate.isValid()) {
            return res.status(400).json({ error: 'Введите корректную дату (YYYY-MM-DD)' });
        }
        
        if (deadlineDate.isBefore(moment(), 'day')) {
            return res.status(400).json({ error: 'Дата должна быть в будущем' });
        }
        
        const [result] = await pool.execute(
            'INSERT INTO savings_goals (name, target_amount, deadline, created_by_telegram_id) VALUES (?, ?, ?, ?)',
            [name, amountNum, deadlineDate.format('YYYY-MM-DD'), 0]
        );
        
        // Логируем
        await pool.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'goal_added', `Цель добавлена: ${name}`, amountNum]
        );
        
        res.status(201).json({
            success: true,
            message: 'Цель создана',
            goal_id: result.insertId
        });
    } catch (error) {
        console.error('Create goal error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function fundGoal(req, res, pool) {
    let connection;
    try {
        const { id } = req.params;
        const { amount } = req.body;
        
        if (!amount) {
            return res.status(400).json({ error: 'Укажите сумму' });
        }
        
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) {
            return res.status(400).json({ error: 'Введите корректную сумму' });
        }
        
        connection = await pool.getConnection();
        await connection.beginTransaction();
        
        // Проверяем цель
        const [goals] = await connection.execute(
            'SELECT * FROM savings_goals WHERE id = ? FOR UPDATE',
            [id]
        );
        
        if (goals.length === 0) {
            await connection.rollback();
            return res.status(404).json({ error: 'Цель не найдена' });
        }
        
        const goal = goals[0];
        
        if (goal.is_completed) {
            await connection.rollback();
            return res.status(400).json({ error: 'Цель уже завершена' });
        }
        
        // Проверяем баланс
        const [budget] = await connection.execute(
            'SELECT current_balance FROM family_budget WHERE id = 1 FOR UPDATE'
        );
        
        if (budget[0].current_balance < amountNum) {
            await connection.rollback();
            return res.status(400).json({ error: 'Недостаточно средств на счету' });
        }
        
        // Проверяем, не превысим ли целевую сумму
        if (goal.current_amount + amountNum > goal.target_amount) {
            const maxAmount = goal.target_amount - goal.current_amount;
            await connection.rollback();
            return res.status(400).json({ 
                error: `Превышена целевая сумма. Максимум можно добавить: ${formatCurrency(maxAmount)}`
            });
        }
        
        // Списываем с бюджета
        await connection.execute(
            'UPDATE family_budget SET current_balance = current_balance - ? WHERE id = 1',
            [amountNum]
        );
        
        // Пополняем цель
        await connection.execute(
            'UPDATE savings_goals SET current_amount = current_amount + ? WHERE id = ?',
            [amountNum, id]
        );
        
        // Проверяем, достигнута ли цель
        const [updatedGoal] = await connection.execute(
            'SELECT current_amount, target_amount FROM savings_goals WHERE id = ?',
            [id]
        );
        
        if (updatedGoal[0].current_amount >= updatedGoal[0].target_amount) {
            await connection.execute(
                'UPDATE savings_goals SET is_completed = TRUE WHERE id = ?',
                [id]
            );
        }
        
        // Логируем
        await connection.execute(
            'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
            [0, 'goal_funded', `Пополнение цели "${goal.name}"`, amountNum]
        );
        
        await connection.commit();
        
        res.json({
            success: true,
            message: `Цель пополнена на ${formatCurrency(amountNum)}`
        });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('Fund goal error:', error);
        res.status(500).json({ success: false, error: error.message });
    } finally {
        if (connection) connection.release();
    }
}

export async function completeGoal(req, res, pool) {
    try {
        const { id } = req.params;
        
        const [result] = await pool.execute(
            'UPDATE savings_goals SET is_completed = TRUE WHERE id = ?',
            [id]
        );
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Цель не найдена' });
        }
        
        res.json({
            success: true,
            message: 'Цель завершена'
        });
    } catch (error) {
        console.error('Complete goal error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function updateGoal(req, res, pool) {
    try {
        const { id } = req.params;
        const { name, target_amount, deadline } = req.body;
        
        const updates = [];
        const params = [];
        
        if (name !== undefined) {
            updates.push('name = ?');
            params.push(name);
        }
        
        if (target_amount !== undefined) {
            const amountNum = parseFloat(target_amount);
            if (isNaN(amountNum) || amountNum <= 0) {
                return res.status(400).json({ error: 'Введите корректную сумму' });
            }
            updates.push('target_amount = ?');
            params.push(amountNum);
        }
        
        if (deadline !== undefined) {
            const deadlineDate = moment(deadline, 'YYYY-MM-DD', true);
            if (!deadlineDate.isValid()) {
                return res.status(400).json({ error: 'Введите корректную дату (YYYY-MM-DD)' });
            }
            updates.push('deadline = ?');
            params.push(deadlineDate.format('YYYY-MM-DD'));
        }
        
        if (updates.length === 0) {
            return res.status(400).json({ error: 'Нет данных для обновления' });
        }
        
        params.push(id);
        
        const query = `UPDATE savings_goals SET ${updates.join(', ')} WHERE id = ?`;
        
        const [result] = await pool.execute(query, params);
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Цель не найдена' });
        }
        
        res.json({
            success: true,
            message: 'Цель обновлена'
        });
    } catch (error) {
        console.error('Update goal error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export async function deleteGoal(req, res, pool) {
    try {
        const { id } = req.params;
        
        const [result] = await pool.execute(
            'DELETE FROM savings_goals WHERE id = ?',
            [id]
        );
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Цель не найдена' });
        }
        
        res.json({
            success: true,
            message: 'Цель удалена'
        });
    } catch (error) {
        console.error('Delete goal error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
}

export default {
    getGoals,
    getActiveGoals,
    getCompletedGoals,
    getGoalById,
    createGoal,
    fundGoal,
    completeGoal,
    updateGoal,
    deleteGoal
};