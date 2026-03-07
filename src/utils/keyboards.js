import { Markup } from 'telegraf';
import { CONFIG } from '../../config.js';

export const mainMenu = Markup.keyboard([
    ['📊 Бюджет', '💰 Расходы'],
    ['📅 Платежи', '🎯 Цели'],
    ['📈 Статистика', '🏠 Дашборд'],
    ['🎚️ Лимиты', '📋 История']
]).resize();

export const budgetMenu = Markup.inlineKeyboard([
    [
        Markup.button.callback('➕ Добавить доход', 'add_income'),
        Markup.button.callback('➖ Снять деньги', 'withdraw_cash')
    ],
    [
        Markup.button.callback('📊 История операций', 'operation_history'),
        Markup.button.callback('🔙 Назад', 'back_to_main')
    ]
]);

export const expensesMenu = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Новый расход', 'add_expense')],
    [Markup.button.callback('📋 Сегодняшние расходы', 'today_expenses')],
    [Markup.button.callback('📊 По категориям', 'expenses_by_category')],
    [Markup.button.callback('🎯 Проверить лимиты', 'check_limits')],
    [Markup.button.callback('🗑️ Удалить расход', 'delete_expense_menu')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

export const paymentsMenu = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Новый платеж', 'add_payment')],
    [Markup.button.callback('📋 Активные платежи', 'active_payments')],
    [Markup.button.callback('🗑️ Удалить платеж', 'delete_payment_menu')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

export const goalsMenu = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Новая цель', 'add_goal')],
    [Markup.button.callback('📋 Мои цели', 'list_goals')],
    [Markup.button.callback('💰 Пополнить цель', 'fund_goal_menu')],
    [Markup.button.callback('✅ Завершить цель', 'complete_goal_menu')],
    [Markup.button.callback('🗑️ Удалить цель', 'delete_goal_menu')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

export const limitsMenu = Markup.inlineKeyboard([
    [Markup.button.callback('🎯 Дневной лимит', 'set_daily_limit')],
    [Markup.button.callback('📅 Месячный лимит', 'set_monthly_limit')],
    [Markup.button.callback('📊 Статистика лимитов', 'limits_statistics')],
    [Markup.button.callback('🔙 Назад', 'back_to_main')]
]);

export function getCategoryKeyboard() {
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
    return Markup.inlineKeyboard(categoryRows);
}