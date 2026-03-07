// ============ КОНФИГУРАЦИЯ БОТА ============
export const CONFIG = {
    // Телеграм
    BOT_TOKEN: '8520168439:AAGmpg6GJ6lQU6Y34xO8H8lkA46dQzI6I10',
    
    // ID пользователей (получить у @userinfobot)
    ALLOWED_USERS: [488796147, 11111111], // Замените на реальные ID
    
    // База данных
    DATABASE: {
        host: 'localhost',
        user: 'LifeGold',
        password: '852456zxC',
        database: 'family_finance',
        port: 3306,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
    },
    
    // Категории расходов
    EXPENSE_CATEGORIES: [
        '🍔 Еда',
        '🚗 Транспорт',
        '🏠 Квартира',
        '⚡ Коммуналка',
        '👕 Одежда',
        '💊 Здоровье',
        '🎁 Развлечения',
        '✈️ Путешествия',
        '🎓 Образование',
        '📱 Связь',
        '💻 Техника',
        '🐶 Домашние',
        '💍 Личное',
        '🏛️ Кредиты',
        '📦 Прочее'
    ],
    
    // Настройки уведомлений
    NOTIFICATIONS: {
        time: '09:00', // Время отправки уведомлений
        daysBefore: [7, 3] // За сколько дней уведомлять
    },
	// Лимиты по умолчанию
    DEFAULT_LIMITS: {
        daily: 5000,
        monthly: 50000
    }
};

// Проверка конфигурации
if (!CONFIG.BOT_TOKEN || CONFIG.BOT_TOKEN === 'ВАШ_ТОКЕН_БОТА') {
    console.error('❌ Установите BOT_TOKEN в config.js');
    process.exit(1);
}

if (CONFIG.ALLOWED_USERS.length !== 2) {
    console.error('❌ Укажите ровно два ID пользователей в ALLOWED_USERS');
    process.exit(1);
}