import moment from 'moment';
import { Markup } from 'telegraf';
import { formatCurrency } from '../utils/index.js';
import { goalsMenu, mainMenu } from '../utils/keyboards.js';

export function registerGoalHandlers(bot, pool, userStates, logger) {
    // Меню целей
    bot.hears('🎯 Цели', async (ctx) => {
        try {
            const [goals] = await pool.execute(
                `SELECT *, (current_amount / target_amount * 100) as progress 
                 FROM savings_goals 
                 WHERE is_completed = FALSE 
                 ORDER BY deadline`
            );
            
            let message = `🎯 *ЦЕЛИ*\n\n`;
            
            if (goals.length === 0) {
                message += `Целей нет`;
            } else {
                goals.forEach(goal => {
                    const progressBar = '█'.repeat(Math.floor(goal.progress / 10)) + 
                                      '░'.repeat(10 - Math.floor(goal.progress / 10));
                    
                    message += `🎯 *${goal.name}*\n`;
                    message += `${progressBar} *${goal.progress.toFixed(1)}%*\n`;
                    message += `💰 ${formatCurrency(goal.current_amount)} / ${formatCurrency(goal.target_amount)}\n`;
                    message += `📅 ${moment(goal.deadline).format('DD.MM.YYYY')}\n\n`;
                });
            }
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...goalsMenu });
        } catch (error) {
            logger.error('Goals menu error:', error);
            await ctx.reply('❌ Ошибка загрузки целей', mainMenu);
        }
    });

    // Добавление цели
    bot.action('add_goal', async (ctx) => {
        userStates.set(ctx.from.id, { action: 'awaiting_goal_name' });
        await ctx.reply('Введите название цели (например: "На машину", "На отпуск"):');
    });

    // Список целей
    bot.action('list_goals', async (ctx) => {
        try {
            const [goals] = await pool.execute(
                'SELECT * FROM savings_goals WHERE is_completed = FALSE ORDER BY created_at DESC'
            );
            
            if (goals.length === 0) {
                await ctx.reply('Нет активных целей.', goalsMenu);
                return;
            }
            
            let message = '🎯 *АКТИВНЫЕ ЦЕЛИ*\n\n';
            
            goals.forEach(goal => {
                const progress = goal.target_amount > 0 ? (goal.current_amount / goal.target_amount * 100).toFixed(1) : 0;
                const progressBar = '█'.repeat(Math.floor(progress / 10)) + '░'.repeat(10 - Math.floor(progress / 10));
                const daysLeft = Math.ceil((new Date(goal.deadline) - new Date()) / (1000 * 60 * 60 * 24));
                
                message += `🎯 *${goal.name}*\n`;
                message += `${progressBar} *${progress}%*\n`;
                message += `💰 ${formatCurrency(goal.current_amount)} / ${formatCurrency(goal.target_amount)}\n`;
                message += `📅 ${moment(goal.deadline).format('DD.MM.YYYY')}\n`;
                message += daysLeft > 0 ? `⏳ Осталось *${daysLeft}* дней\n\n` : '📌 *Срок истек*\n\n';
            });
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...goalsMenu });
        } catch (error) {
            logger.error('Список целей error:', error);
            await ctx.reply('❌ Ошибка загрузки целей', goalsMenu);
        }
    });

    // Пополнение цели (меню)
    bot.action('fund_goal_menu', async (ctx) => {
        try {
            const [goals] = await pool.execute(
                'SELECT * FROM savings_goals WHERE is_completed = FALSE ORDER BY name'
            );
            
            if (goals.length === 0) {
                await ctx.reply('Нет целей для пополнения.', goalsMenu);
                return;
            }
            
            const buttons = goals.map(goal => [
                Markup.button.callback(`💰 ${goal.name}`, `select_goal_${goal.id}`)
            ]);
            
            buttons.push([Markup.button.callback('🔙 Назад', 'back_to_goals')]);
            
            try {
                await ctx.editMessageText(
                    'Выберите цель для пополнения:',
                    Markup.inlineKeyboard(buttons)
                );
            } catch (error) {
                await ctx.reply(
                    'Выберите цель для пополнения:',
                    Markup.inlineKeyboard(buttons)
                );
            }
        } catch (error) {
            logger.error('Пополнение цели menu error:', error);
            await ctx.reply('❌ Ошибка при загрузке целей', goalsMenu);
        }
    });

    // Завершение цели (меню)
    bot.action('complete_goal_menu', async (ctx) => {
        try {
            const [goals] = await pool.execute(
                'SELECT * FROM savings_goals WHERE is_completed = FALSE ORDER BY name'
            );
            
            if (goals.length === 0) {
                await ctx.reply('Нет целей для завершения.', goalsMenu);
                return;
            }
            
            const buttons = goals.map(goal => [
                Markup.button.callback(`✅ ${goal.name}`, `complete_goal_${goal.id}`)
            ]);
            
            buttons.push([Markup.button.callback('🔙 Назад', 'back_to_goals')]);
            
            try {
                await ctx.editMessageText(
                    'Выберите цель для завершения:',
                    Markup.inlineKeyboard(buttons)
                );
            } catch (error) {
                await ctx.reply(
                    'Выберите цель для завершения:',
                    Markup.inlineKeyboard(buttons)
                );
            }
        } catch (error) {
            logger.error('Завершение цели menu error:', error);
            await ctx.reply('❌ Ошибка при загрузке целей', goalsMenu);
        }
    });

    // Удаление цели (меню)
    bot.action('delete_goal_menu', async (ctx) => {
        try {
            const [goals] = await pool.execute(
                'SELECT * FROM savings_goals ORDER BY name'
            );
            
            if (goals.length === 0) {
                await ctx.reply('Нет целей для удаления.', goalsMenu);
                return;
            }
            
            const buttons = goals.map(goal => [
                Markup.button.callback(`🗑️ ${goal.name}`, `delete_goal_${goal.id}`)
            ]);
            
            buttons.push([Markup.button.callback('🔙 Назад', 'back_to_goals')]);
            
            try {
                await ctx.editMessageText(
                    'Выберите цель для удаления:',
                    Markup.inlineKeyboard(buttons)
                );
            } catch (error) {
                await ctx.reply(
                    'Выберите цель для удаления:',
                    Markup.inlineKeyboard(buttons)
                );
            }
        } catch (error) {
            logger.error('Удаление цели menu error:', error);
            await ctx.reply('❌ Ошибка при загрузке целей', goalsMenu);
        }
    });

    // Обработка выбора цели для пополнения
    bot.action(/select_goal_(\d+)/, async (ctx) => {
        const goalId = ctx.match[1];
        userStates.set(ctx.from.id, { 
            action: 'awaiting_goal_fund_amount',
            goalId: goalId
        });
        
        try {
            const [goals] = await pool.execute(
                'SELECT * FROM savings_goals WHERE id = ?',
                [goalId]
            );
            
            if (goals.length > 0) {
                const goal = goals[0];
                await ctx.reply(
                    `🎯 *${goal.name}*\n` +
                    `💰 Текущая сумма: ${formatCurrency(goal.current_amount)}\n` +
                    `🎯 Целевая сумма: ${formatCurrency(goal.target_amount)}\n\n` +
                    `Введите сумму для пополнения:`,
                    { parse_mode: 'Markdown' }
                );
            }
        } catch (error) {
            logger.error('Выбор цели error:', error);
            await ctx.reply('❌ Ошибка при выборе цели', goalsMenu);
        }
    });

    // Обработка завершения цели
    bot.action(/complete_goal_(\d+)/, async (ctx) => {
        const goalId = ctx.match[1];
        
        try {
            await pool.execute(
                'UPDATE savings_goals SET is_completed = TRUE WHERE id = ?',
                [goalId]
            );
            
            await ctx.reply('✅ Цель завершена!', goalsMenu);
        } catch (error) {
            logger.error('Завершение цели error:', error);
            await ctx.reply('❌ Ошибка при завершении цели', goalsMenu);
        }
    });

    // Обработка удаления цели
    bot.action(/delete_goal_(\d+)/, async (ctx) => {
        const goalId = ctx.match[1];
        
        try {
            await pool.execute(
                'DELETE FROM savings_goals WHERE id = ?',
                [goalId]
            );
            
            await ctx.reply('✅ Цель удалена!', goalsMenu);
        } catch (error) {
            logger.error('Удаление цели error:', error);
            await ctx.reply('❌ Ошибка при удалении цели', goalsMenu);
        }
    });

    // Навигация назад
    bot.action('back_to_goals', async (ctx) => {
        try {
            await ctx.editMessageText('Меню целей:', goalsMenu);
        } catch (error) {
            await ctx.reply('Меню целей:', goalsMenu);
        }
    });
}