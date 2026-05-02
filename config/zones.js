// Все разрешенные зоны (в разных вариантах написания)
const ALLOWED_ZONES = [
    'МСК Белов Кузнецкий мост- Цветной бульвар',
    'МСК Белов Окружная',
    'МСК Белов Сухаревская - Алексеевская',
    'МСК Белов Тверская',
    'МСК Белов Тимирязевская',
    'МСК Белов Медведково',
    'МСК Белов Свиблово',
    'МСК Белов Ховрино'
];

// Нормализация названия зоны (удаляем лишние пробелы)
function normalizeZone(zone) {
    if (!zone) return '';
    return zone.trim().replace(/\s+/g, ' ');
}

// Проверка, входит ли зона в список разрешенных
function isAllowedZone(zone) {
    const normalizedZone = normalizeZone(zone);
    return ALLOWED_ZONES.some(allowed => normalizeZone(allowed) === normalizedZone);
}

// Получение короткого названия зоны (без "МСК Белов")
function getShortZoneName(fullZone) {
    if (!fullZone) return '';
    let short = fullZone.replace(/МСК\s+Белов\s*/i, '').trim();
    if (short === fullZone) {
        short = fullZone.replace(/МСК\s*/i, '').trim();
    }
    return short;
}

module.exports = {
    ALLOWED_ZONES,
    normalizeZone,
    isAllowedZone,
    getShortZoneName
};