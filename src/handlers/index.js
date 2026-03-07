import { registerBudgetHandlers } from './budget.js';
import { registerExpenseHandlers } from './expenses.js';
import { registerPaymentHandlers } from './payments.js';
import { registerGoalHandlers } from './goals.js';
import { registerLimitHandlers } from './limits.js';
import { mainMenu } from '../utils/keyboards.js';
import { formatCurrency } from '../utils/index.js';

export function registerAllHandlers(bot, pool, userStates, logger) {
    registerBudgetHandlers(bot, pool, userStates);
    registerExpenseHandlers(bot, pool, userStates, logger);
    registerPaymentHandlers(bot, pool, userStates, logger);
    registerGoalHandlers(bot, pool, userStates, logger);
    registerLimitHandlers(bot, pool, userStates, logger);
    
    // Статистика
    bot.hears('📈 Статистика', async (ctx) => {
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

    // История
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

    // Назад
    bot.hears('🔙 Назад', async (ctx) => {
        await ctx.reply('Главное меню:', mainMenu);
    });

    // Навигация назад (inline кнопки)
    bot.action('back_to_main', async (ctx) => {
        try {
            await ctx.editMessageText('Главное меню:', mainMenu);
        } catch (error) {
            await ctx.reply('Главное меню:', mainMenu);
        }
    });
}