import moment from 'moment';
import { Markup } from 'telegraf';
import { formatCurrency } from '../utils/index.js';
import { paymentsMenu, mainMenu } from '../utils/keyboards.js';

export function registerPaymentHandlers(bot, pool, userStates, logger) {
    // Меню платежей
    bot.hears('📅 Платежи', async (ctx) => {
        try {
            const [payments] = await pool.execute(
                'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY payment_day'
            );
            
            let message = `📅 *ПЛАТЕЖИ*\n\n`;
            
            if (payments.length === 0) {
                message += `Платежей нет`;
            } else {
                const today = new Date();
                const currentDay = today.getDate();
                
                payments.forEach(payment => {
                    let daysLeft = payment.payment_day - currentDay;
                    if (daysLeft < 0) {
                        const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
                        daysLeft = payment.payment_day + (lastDayOfMonth - currentDay);
                    }
                    
                    message += `📌 *${payment.name}*\n`;
                    message += `💰 ${formatCurrency(payment.amount)}\n`;
                    message += `📅 ${payment.payment_day} число`;
                    
                    if (daysLeft === 0) {
                        message += ` (⏰ *сегодня!*)\n`;
                    } else {
                        message += ` (⏳ через *${daysLeft}* дн.)\n`;
                    }
                    message += `\n`;
                });
            }
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...paymentsMenu });
        } catch (error) {
            logger.error('Payments menu error:', error);
            await ctx.reply('❌ Ошибка загрузки платежей', mainMenu);
        }
    });

    // Добавление платежа
    bot.action('add_payment', async (ctx) => {
        userStates.set(ctx.from.id, { action: 'awaiting_payment_name' });
        await ctx.reply('Введите название платежа (например: "Интернет", "Кредит"):');
    });

    // Активные платежи
    bot.action('active_payments', async (ctx) => {
        try {
            const [payments] = await pool.execute(
                'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY payment_day'
            );
            
            if (payments.length === 0) {
                await ctx.reply('Нет активных платежей.', paymentsMenu);
                return;
            }
            
            let message = '📋 *АКТИВНЫЕ ПЛАТЕЖИ*\n\n';
            let total = 0;
            const today = new Date();
            const currentDay = today.getDate();
            
            payments.forEach(payment => {
                message += `📌 *${payment.name}*\n`;
                message += `💰 ${formatCurrency(payment.amount)}\n`;
                message += `📅 ${payment.payment_day} число\n`;
                
                let daysLeft = payment.payment_day - currentDay;
                if (daysLeft < 0) {
                    const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
                    daysLeft = payment.payment_day + (lastDayOfMonth - currentDay);
                }
                
                if (daysLeft === 0) {
                    message += `⏰ *Платеж сегодня!*\n`;
                } else {
                    message += `⏳ Через *${daysLeft}* дней\n`;
                }
                
                message += `\n`;
                total += payment.amount;
            });
            
            message += `📊 *ОБЩАЯ СУММА В МЕСЯЦ:* ${formatCurrency(total)}`;
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...paymentsMenu });
        } catch (error) {
            logger.error('Активные платежи error:', error);
            await ctx.reply('❌ Ошибка загрузки платежей', paymentsMenu);
        }
    });

    // Удаление платежа (меню)
    bot.action('delete_payment_menu', async (ctx) => {
        try {
            const [payments] = await pool.execute(
                'SELECT * FROM payment_schedule WHERE is_active = TRUE ORDER BY name'
            );
            
            if (payments.length === 0) {
                await ctx.reply('Нет платежей для удаления.', paymentsMenu);
                return;
            }
            
            const buttons = payments.map(payment => [
                Markup.button.callback(`🗑️ ${payment.name}`, `delete_payment_${payment.id}`)
            ]);
            
            buttons.push([Markup.button.callback('🔙 Назад', 'back_to_payments')]);
            
            try {
                await ctx.editMessageText(
                    'Выберите платеж для удаления:',
                    Markup.inlineKeyboard(buttons)
                );
            } catch (error) {
                await ctx.reply(
                    'Выберите платеж для удаления:',
                    Markup.inlineKeyboard(buttons)
                );
            }
        } catch (error) {
            logger.error('Удаление платежа menu error:', error);
            await ctx.reply('❌ Ошибка при загрузке платежей', paymentsMenu);
        }
    });

    // Обработка удаления платежа
    bot.action(/delete_payment_(\d+)/, async (ctx) => {
        const paymentId = ctx.match[1];
        
        try {
            await pool.execute(
                'DELETE FROM payment_schedule WHERE id = ?',
                [paymentId]
            );
            
            await ctx.reply('✅ Платеж удален!', paymentsMenu);
        } catch (error) {
            logger.error('Удаление платежа error:', error);
            await ctx.reply('❌ Ошибка при удалении платежа', paymentsMenu);
        }
    });

    // Генерация кнопок дней для платежей
    for (let day = 1; day <= 31; day++) {
        bot.action(`set_payment_day_${day}`, async (ctx) => {
            const userId = ctx.from.id;
            const state = userStates.get(userId);
            
            if (state?.action === 'awaiting_payment_day') {
                try {
                    await pool.execute(
                        'INSERT INTO payment_schedule (name, amount, payment_day, created_by_telegram_id) VALUES (?, ?, ?, ?)',
                        [state.name, state.amount, day, userId]
                    );
                    
                    await pool.execute(
                        'INSERT INTO operations_log (telegram_id, action, details, amount) VALUES (?, ?, ?, ?)',
                        [userId, 'payment_added', `Платеж "${state.name}": ${formatCurrency(state.amount)} (${day} число)`, state.amount]
                    );
                    
                    userStates.delete(userId);
                    await ctx.reply(
                        `✅ Платеж добавлен!\n📌 ${state.name}\n💰 ${formatCurrency(state.amount)}\n📅 ${day} число каждого месяца`,
                        mainMenu
                    );
                } catch (error) {
                    logger.error('Добавление платежа error:', error);
                    await ctx.reply('❌ Ошибка при добавлении платежа', mainMenu);
                }
            }
        });
    }

    // Навигация назад
    bot.action('back_to_payments', async (ctx) => {
        try {
            await ctx.editMessageText('Меню платежей:', paymentsMenu);
        } catch (error) {
            await ctx.reply('Меню платежей:', paymentsMenu);
        }
    });
}