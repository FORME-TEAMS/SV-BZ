import moment from 'moment';
import { Markup } from 'telegraf';
import { formatCurrency, getLimitStatus } from '../utils/index.js';
import { expensesMenu, mainMenu } from '../utils/keyboards.js';
import { CONFIG } from '../../config.js';

export function registerExpenseHandlers(bot, pool, userStates, logger) {
    // Меню расходов
    bot.hears('💰 Расходы', async (ctx) => {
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
        } catch (error) {
            logger.error('Expenses menu error:', error);
            await ctx.reply('❌ Ошибка загрузки данных о расходах', mainMenu);
        }
    });

    // Добавление расхода - выбор категории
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
        
        try {
            await ctx.editMessageText(
                'Выберите категорию расхода:',
                Markup.inlineKeyboard(categoryRows)
            );
        } catch (error) {
            logger.error('Add expense category selection error:', error);
            await ctx.reply('Выберите категорию расхода:', Markup.inlineKeyboard(categoryRows));
        }
    });

    // Обработка выбора категории
    CONFIG.EXPENSE_CATEGORIES.forEach((category, index) => {
        bot.action(`expense_category_${index}`, async (ctx) => {
            userStates.set(ctx.from.id, { 
                action: 'awaiting_expense_amount',
                category: category
            });
            try {
                await ctx.reply(`Категория: ${category}\n\nВведите сумму расхода:`);
            } catch (error) {
                logger.error('Category selection error:', error);
                await ctx.reply('Ошибка выбора категории, попробуйте снова.', mainMenu);
            }
        });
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

    // Удаление расхода (меню)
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
            
            try {
                await ctx.editMessageText(
                    'Выберите расход для удаления:',
                    Markup.inlineKeyboard(buttons)
                );
            } catch (error) {
                await ctx.reply(
                    'Выберите расход для удаления:',
                    Markup.inlineKeyboard(buttons)
                );
            }
        } catch (error) {
            logger.error('Удаление расхода menu error:', error);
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

    // Навигация назад
    bot.action('back_to_expenses', async (ctx) => {
        try {
            await ctx.editMessageText('Меню расходов:', expensesMenu);
        } catch (error) {
            await ctx.reply('Меню расходов:', expensesMenu);
        }
    });
}