// Только первичный bootstrap-администратор для пустой базы.
// В production задайте BOOTSTRAP_ADMIN_LOGIN и BOOTSTRAP_ADMIN_PASSWORD в env.
const login = process.env.BOOTSTRAP_ADMIN_LOGIN || (process.env.NODE_ENV === 'production' ? '' : 'LifeGold');
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : '852456zxC');

module.exports = login && password ? [{ login, password, role: 'admin' }] : [];
