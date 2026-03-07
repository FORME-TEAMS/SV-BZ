import moment from 'moment';
import { formatCurrency, getLimitStatus } from '../utils/index.js';
import { limitsMenu, mainMenu } from '../utils/keyboards.js';
import { CONFIG } from '../../config.js';

export function registerLimitHandlers(bot, pool, userStates, logger) {
    // Меню лимитов
    bot.hears('🎚️ Лимиты', async (ctx) => {
        try {
            const [limits] = await pool.execute(
                `SELECT * FROM spending_limits 
                 WHERE is_active = TRUE 
                 ORDER BY limit_type, start_date DESC`
            );
            
            const [todayExpenses] = await pool.execute(
                'SELECT SUM(amount) as total FROM expenses WHERE DATE(expense_date) = CURDATE()'
            );
            
            const [monthExpenses] = await pool.execute(
                `SELECT SUM(amount) as total 
                 FROM expenses 
                 WHERE MONTH(expense_date) = MONTH(CURDATE()) 
                 AND YEAR(expense_date) = YEAR(CURDATE())`
            );
            
            let message = `🎚️ *ЛИМИТЫ ТРАТ*\n\n`;
            
            const dailyLimit = limits.find(l => l.limit_type === 'daily')?.amount || CONFIG.DEFAULT_LIMITS.daily;
            const dailyUsed = todayExpenses[0]?.total || 0;
            const dailyRemaining = Math.max(0, dailyLimit - dailyUsed);
            const dailyUsage = dailyLimit > 0 ? (dailyUsed / dailyLimit * 100).toFixed(1) : 0;
            const dailyStatus = getLimitStatus(dailyUsage);
            
            message += `📅 *Дневной лимит:* ${formatCurrency(dailyLimit)}\n`;
            message += `💸 *Потрачено сегодня:* ${formatCurrency(dailyUsed)}\n`;
            message += `💡 *Осталось:* ${formatCurrency(dailyRemaining)}\n`;
            message += `📊 *Использовано:* ${dailyUsage}%\n`;
            message += `📌 *Статус:* ${dailyStatus === 'exceeded' ? '🚨 Превышен' : dailyStatus === 'warning' ? '⚠️ Внимание' : '✅ В норме'}\n\n`;
            
            const monthlyLimit = limits.find(l => l.limit_type === 'monthly')?.amount || CONFIG.DEFAULT_LIMITS.monthly;
            const monthlyUsed = monthExpenses[0]?.total || 0;
            const monthlyRemaining = Math.max(0, monthlyLimit - monthlyUsed);
            const monthlyUsage = monthlyLimit > 0 ? (monthlyUsed / monthlyLimit * 100).toFixed(1) : 0;
            const monthlyStatus = getLimitStatus(monthlyUsage);
            
            message += `📆 *Месячный лимит:* ${formatCurrency(monthlyLimit)}\n`;
            message += `💸 *Потрачено в месяце:* ${formatCurrency(monthlyUsed)}\n`;
            message += `💡 *Осталось:* ${formatCurrency(monthlyRemaining)}\n`;
            message += `📊 *Использовано:* ${monthlyUsage}%\n`;
            message += `📌 *Статус:* ${monthlyStatus === 'exceeded' ? '🚨 Превышен' : monthlyStatus === 'warning' ? '⚠️ Внимание' : '✅ В норме'}`;
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...limitsMenu });
        } catch (error) {
            logger.error('Limits menu error:', error);
            await ctx.reply('❌ Ошибка загрузки лимитов', mainMenu);
        }
    });

    // Установка дневного лимита
    bot.action('set_daily_limit', async (ctx) => {
        userStates.set(ctx.from.id, { action: 'awaiting_daily_limit' });
        await ctx.reply('Введите дневной лимит трат:');
    });

    // Установка месячного лимита
    bot.action('set_monthly_limit', async (ctx) => {
        userStates.set(ctx.from.id, { action: 'awaiting_monthly_limit' });
        await ctx.reply('Введите месячный лимит трат:');
    });

    // Статистика лимитов
    bot.action('limits_statistics', async (ctx) => {
        try {
            const [limitsHistory] = await pool.execute(
                `SELECT * FROM spending_limits 
                 ORDER BY created_at DESC 
                 LIMIT 10`
            );
            
            if (limitsHistory.length === 0) {
                await ctx.reply('История лимитов пуста.', limitsMenu);
                return;
            }
            
            let message = `📊 *ИСТОРИЯ ЛИМИТОВ*\n\n`;
            
            limitsHistory.forEach(limit => {
                const date = moment(limit.created_at).format('DD.MM.YYYY');
                const type = limit.limit_type === 'daily' ? '📅 Дневной' : '📆 Месячный';
                const status = limit.is_active ? '✅ Активен' : '❌ Не активен';
                
                message += `${type} лимит\n`;
                message += `💰 ${formatCurrency(limit.amount)}\n`;
                message += `📅 С ${limit.start_date}\n`;
                message += `📌 ${status}\n`;
                message += `🕒 ${date}\n\n`;
            });
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...limitsMenu });
        } catch (error) {
            logger.error('Limits statistics error:', error);
            await ctx.reply('❌ Ошибка загрузки статистики лимитов', limitsMenu);
        }
    });

    // Навигация назад
    bot.action('back_to_limits', async (ctx) => {
        try {
            await ctx.editMessageText('Меню лимитов:', limitsMenu);
        } catch (error) {
            await ctx.reply('Меню лимитов:', limitsMenu);
        }
    });
}