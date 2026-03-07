import moment from 'moment';
import { Markup } from 'telegraf';
import { formatCurrency, getLimitStatus } from '../utils/index.js';
import { mainMenu } from '../utils/keyboards.js';
import { CONFIG } from '../../config.js';

export function registerTextHandlers(bot, pool, userStates, logger) {
    bot.on('text', async (ctx) => {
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
                
                // ВАЖНО: Уже списали со счета в предыдущем шаге
                // НЕ добавляем снова списание!
                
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
}