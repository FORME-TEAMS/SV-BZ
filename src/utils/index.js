import { CONFIG } from '../../config.js';

export function isAllowedUser(telegramId) {
    return CONFIG.ALLOWED_USERS.includes(telegramId);
}

export function formatCurrency(amount) {
    return new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency: 'RUB',
        minimumFractionDigits: 0
    }).format(amount);
}

export function getLimitStatus(usage) {
    if (usage >= 100) return 'exceeded';
    if (usage >= 80) return 'warning';
    return 'normal';
}

export const userStates = new Map();