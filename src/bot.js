import { Telegraf } from 'telegraf';
import cron from 'node-cron';
import { CONFIG } from '../config.js';
import { isAllowedUser } from './utils/index.js';
import { mainMenu } from './utils/keyboards.js';
import { registerAllHandlers } from './handlers/index.js';
import { registerTextHandlers } from './handlers/text.js';

export function createBot(pool, logger) {
    const bot = new Telegraf(CONFIG.BOT_TOKEN);
    
    // Команда start
    bot.command('start', async (ctx) => {
        if (!isAllowedUser(ctx.from.id)) {
            return ctx.reply('⛔ Доступ запрещен');
        }
        
        await ctx.reply(
            `👨‍👩‍👧 Добро пожаловать в семейный финансовый бот!\n\n` +
            `💼 *Основные функции:*\n` +
            `📊 Бюджет - управление доходами\n` +
            `💰 Расходы - учет трат\n` +
            `🎚️ Лимиты - контроль расходов\n` +
            `📅 Платежи - график регулярных платежей\n` +
            `🎯 Цели - накопления на мечты\n` +
            `📈 Статистика - аналитика\n` +
            `🏠 Дашборд - веб-панель управления\n\n` +
            `🌐 Веб-дашборд: http://localhost:${CONFIG.PORT || 3000}`,
            { parse_mode: 'Markdown', ...mainMenu }
        );
    });

    // Регистрация всех обработчиков
    registerAllHandlers(bot, pool, new Map(), logger);
    
    // Регистрация обработчиков текстовых сообщений
    registerTextHandlers(bot, pool, new Map(), logger);

    // Настройка cron заданий
    setupCronJobs(bot, pool, logger);

    return bot;
}

function setupCronJobs(bot, pool, logger) {
    // Уведомления о платежах (каждый день в 9:00)
    cron.schedule('0 9 * * *', async () => {
        try {
            const today = new Date();
            const currentDay = today.getDate();
            
            // Уведомления за 7 дней
            const targetDay7 = (currentDay + 7);
            let day7 = targetDay7;
            
            // Уведомления за 3 дня
            const targetDay3 = (currentDay + 3);
            let day3 = targetDay3;
            
            const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
            
            if (day7 > lastDayOfMonth) {
                day7 = day7 - lastDayOfMonth;
            }
            
            if (day3 > lastDayOfMonth) {
                day3 = day3 - lastDayOfMonth;
            }
            
            const [payments7] = await pool.execute(
                'SELECT * FROM payment_schedule WHERE payment_day = ? AND is_active = TRUE',
                [day7]
            );
            
            const [payments3] = await pool.execute(
                'SELECT * FROM payment_schedule WHERE payment_day = ? AND is_active = TRUE',
                [day3]
            );
            
            // Отправляем уведомления
            for (const userId of CONFIG.ALLOWED_USERS) {
                let message = '';
                
                if (payments7.length > 0) {
                    message += '🔔 *ЧЕРЕЗ 7 ДНЕЙ ПЛАТЕЖИ:*\n';
                    payments7.forEach(payment => {
                        message += `📌 ${payment.name}: ${formatCurrency(payment.amount)}\n`;
                    });
                    message += '\n';
                }
                
                if (payments3.length > 0) {
                    message += '🔔 *ЧЕРЕЗ 3 ДНЯ ПЛАТЕЖИ:*\n';
                    payments3.forEach(payment => {
                        message += `📌 ${payment.name}: ${formatCurrency(payment.amount)}\n`;
                    });
                }
                
                if (message) {
                    try {
                        await bot.telegram.sendMessage(userId, message, { parse_mode: 'Markdown' });
                    } catch (error) {
                        logger.error(`Ошибка отправки уведомления пользователю ${userId}:`, error);
                    }
                }
            }
            
        } catch (error) {
            logger.error('Планировщик уведомлений error:', error);
        }
    });

    // Уведомления о лимитах (каждый день в 20:00)
    cron.schedule('0 20 * * *', async () => {
        try {
            // Получаем текущие лимиты и расходы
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
            
            const dailyUsage = dailyLimitAmount > 0 ? (todayTotal / dailyLimitAmount * 100).toFixed(1) : 0;
            const monthlyUsage = monthlyLimitAmount > 0 ? (monthTotal / monthlyLimitAmount * 100).toFixed(1) : 0;
            
            // Отправляем уведомления если использование более 70%
            if (dailyUsage >= 70 || monthlyUsage >= 70) {
                for (const userId of CONFIG.ALLOWED_USERS) {
                    let message = `📊 *СВОДКА ПО ЛИМИТАМ*\n\n`;
                    
                    if (dailyUsage >= 100) {
                        message += `🚨 *ДНЕВНОЙ ЛИМИТ ПРЕВЫШЕН!*\n`;
                        message += `📅 Сегодня потрачено: ${formatCurrency(todayTotal)}\n`;
                        message += `🎯 Дневной лимит: ${formatCurrency(dailyLimitAmount)}\n`;
                        message += `📊 Превышение: ${formatCurrency(todayTotal - dailyLimitAmount)}\n\n`;
                    } else if (dailyUsage >= 80) {
                        message += `⚠️ *ВНИМАНИЕ: ДНЕВНОЙ ЛИМИТ ПОЧТИ ИСЧЕРПАН*\n`;
                        message += `📅 Сегодня потрачено: ${formatCurrency(todayTotal)}\n`;
                        message += `🎯 Дневной лимит: ${formatCurrency(dailyLimitAmount)}\n`;
                        message += `💡 Осталось: ${formatCurrency(dailyLimitAmount - todayTotal)}\n`;
                        message += `📊 Использовано: ${dailyUsage}%\n\n`;
                    } else if (dailyUsage >= 70) {
                        message += `ℹ️ *ИНФОРМАЦИЯ О ДНЕВНОМ ЛИМИТЕ*\n`;
                        message += `📅 Сегодня потрачено: ${formatCurrency(todayTotal)}\n`;
                        message += `🎯 Дневной лимит: ${formatCurrency(dailyLimitAmount)}\n`;
                        message += `💡 Осталось: ${formatCurrency(dailyLimitAmount - todayTotal)}\n`;
                        message += `📊 Использовано: ${dailyUsage}%\n\n`;
                    }
                    
                    if (monthlyUsage >= 100) {
                        message += `🚨 *МЕСЯЧНЫЙ ЛИМИТ ПРЕВЫШЕН!*\n`;
                        message += `📆 В месяце потрачено: ${formatCurrency(monthTotal)}\n`;
                        message += `🎯 Месячный лимит: ${formatCurrency(monthlyLimitAmount)}\n`;
                        message += `📊 Превышение: ${formatCurrency(monthTotal - monthlyLimitAmount)}\n`;
                    } else if (monthlyUsage >= 80) {
                        message += `⚠️ *ВНИМАНИЕ: МЕСЯЧНЫЙ ЛИМИТ ПОЧТИ ИСЧЕРПАН*\n`;
                        message += `📆 В месяце потрачено: ${formatCurrency(monthTotal)}\n`;
                        message += `🎯 Месячный лимит: ${formatCurrency(monthlyLimitAmount)}\n`;
                        message += `💡 Осталось: ${formatCurrency(monthlyLimitAmount - monthTotal)}\n`;
                        message += `📊 Использовано: ${monthlyUsage}%`;
                    } else if (monthlyUsage >= 70) {
                        message += `ℹ️ *ИНФОРМАЦИЯ О МЕСЯЧНОМ ЛИМИТЕ*\n`;
                        message += `📆 В месяце потрачено: ${formatCurrency(monthTotal)}\n`;
                        message += `🎯 Месячный лимит: ${formatCurrency(monthlyLimitAmount)}\n`;
                        message += `💡 Осталось: ${formatCurrency(monthlyLimitAmount - monthTotal)}\n`;
                        message += `📊 Использовано: ${monthlyUsage}%`;
                    }
                    
                    if (message.length > 30) {
                        try {
                            await bot.telegram.sendMessage(userId, message, { parse_mode: 'Markdown' });
                        } catch (error) {
                            logger.error(`Ошибка отправки уведомления о лимитах пользователю ${userId}:`, error);
                        }
                    }
                }
            }
            
        } catch (error) {
            logger.error('Планировщик уведомлений о лимитах error:', error);
        }
    });
}

// Helper function for formatting currency (нужно импортировать)
function formatCurrency(amount) {
    return new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency: 'RUB',
        minimumFractionDigits: 0
    }).format(amount);
}