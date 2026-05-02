const ZONES_BY_ROLE = {
    courier: [
        'МСК Белов Кузнецкий мост- Цветной бульвар',
        'МСК Белов Окружная',
        'МСК Белов Сухаревская - Алексеевская',
        'МСК Белов Тверская',
        'МСК Белов Тимирязевская',
        'МСК Белов Медведково',
        'МСК Белов Свиблово',
        'МСК Белов Ховрино'
    ],
    engineer: [
        'МУВ_МСК Корецкий САО',
        'МУВ_МСК Корецкий СВАО',
        'МУВ_МСК Корецкий ЦАО',
        'ИНЖ_МСК Корецкий САО',
        'ИНЖ_МСК Корецкий СВАО'
    ]
};

const ALLOWED_ZONES = [...ZONES_BY_ROLE.courier, ...ZONES_BY_ROLE.engineer];

function normalizeZone(zone) {
    if (!zone) return '';
    return zone.trim().replace(/\s+/g, ' ');
}

function getAllowedZonesByRole(roleType = 'courier') {
    const key = roleType === 'engineer' ? 'engineer' : 'courier';
    return ZONES_BY_ROLE[key];
}

function isAllowedZone(zone) {
    const normalizedZone = normalizeZone(zone);
    return ALLOWED_ZONES.some(allowed => normalizeZone(allowed) === normalizedZone);
}

function getShortZoneName(fullZone) {
    if (!fullZone) return '';

    const normalized = normalizeZone(fullZone);

    if (/^МУВ_МСК\s+Корецкий\s+/i.test(normalized)) {
        return `Мувер — ${normalized.replace(/^МУВ_МСК\s+Корецкий\s+/i, '').trim()}`;
    }

    if (/^ИНЖ_МСК\s+Корецкий\s+/i.test(normalized)) {
        return `Инженер — ${normalized.replace(/^ИНЖ_МСК\s+Корецкий\s+/i, '').trim()}`;
    }

    let short = normalized
        .replace(/МСК\s+Белов\s*/i, '')
        .replace(/МСК\s*/i, '')
        .trim();

    return short;
}

module.exports = {
    ALLOWED_ZONES,
    ZONES_BY_ROLE,
    getAllowedZonesByRole,
    normalizeZone,
    isAllowedZone,
    getShortZoneName
};
