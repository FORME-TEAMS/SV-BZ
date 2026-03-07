import moment from 'moment';
import { formatCurrency } from '../utils/index.js';
import { budgetMenu } from '../utils/keyboards.js';

export function registerBudgetHandlers(bot, pool, userStates) {
    // Обработчик для меню бюджета
    bot.hears('📊 Бюджет', async (ctx) => {
        const [budget] = await pool.execute(
            'SELECT * FROM family_budget WHERE id = 1'
        );
        
        const budgetData = budget[0] || { total_income: 0, current_balance: 0 };
        
        await ctx.reply(
            `💼 *СЕМЕЙНЫЙ БЮДЖЕТ*\n\n` +
            `💰 *Общий доход:* ${formatCurrency(budgetData.total_income)}\n` +
            `💵 *Текущий баланс:* ${formatCurrency(budgetData.current_balance)}\n` +
            `📅 *Обновлено:* ${moment(budgetData.updated_at).format('DD.MM.YYYY HH:mm')}`,
            { parse_mode: 'Markdown', ...budgetMenu }
        );
    });

    // Добавление дохода
    bot.action('add_income', async (ctx) => {
        userStates.set(ctx.from.id, { action: 'awaiting_income_amount' });
        await ctx.reply('Введите сумму дохода:');
    });

    // Снятие наличных
    bot.action('withdraw_cash', async (ctx) => {
        userStates.set(ctx.from.id, { action: 'awaiting_withdraw_amount' });
        await ctx.reply('Введите сумму для снятия:');
    });

    // История операций
    bot.action('operation_history', async (ctx) => {
        try {
            const [operations] = await pool.execute(
                'SELECT * FROM operations_log ORDER BY created_at DESC LIMIT 10'
            );
            
            if (operations.length === 0) {
                await ctx.reply('История операций пуста.', budgetMenu);
                return;
            }
            
            let message = '📊 *ПОСЛЕДНИЕ ОПЕРАЦИИ*\n\n';
            
            operations.forEach(op => {
                const time = moment(op.created_at).format('DD.MM HH:mm');
                
                let displayText = op.details || op.action;
                let icon = '⚙️';
                
                if (op.action.includes('income')) {
                    icon = '💰';
                    displayText = `Доход: ${op.amount ? formatCurrency(op.amount) : ''}`;
                } else if (op.action.includes('expense') || op.action === 'cash_withdrawn') {
                    icon = '💸';
                    displayText = `Расход: ${op.amount ? formatCurrency(op.amount) : ''}`;
                } else if (op.action.includes('goal')) {
                    icon = '🎯';
                } else if (op.action.includes('limit')) {
                    icon = '🎚️';
                }
                
                message += `${icon} ${time}\n`;
                message += `${displayText}\n\n`;
            });
            
            await ctx.reply(message, { parse_mode: 'Markdown', ...budgetMenu });
        } catch (error) {
            logger.error('История операций error:', error);
            await ctx.reply('❌ Ошибка загрузки истории', budgetMenu);
        }
    });
}