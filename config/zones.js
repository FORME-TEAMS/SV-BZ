const ZONES_BY_ROLE = {
    courier: [
        'МСК Белов Кузнецкий мост- Цветной бульвар',
        'МСК Белов Окружная',
        'МСК Белов Сухаревская - Алексеевская',
        'МСК Белов Тверская',
        'МСК Белов Тимирязевская',
        'МСК Белов Медведково',
        'МСК Белов Свиблово',
        'МСК Белов Ховрино',
		'МСК_Иващук_Печатники',
		'МСК Иващук_Павелецкая',
		'МСК Иващук_Нагатинский Затон',
		'МСК Иващук Царицыно',
		'МСК Иващук Марьино',
		'МСК Иващук Автозаводская',
		'МСК Иващук Братиславская',
		'МСК Иващук Домодедовская',
		'МСК Мухачев_Раменки-Университет ',
		'МСК Мухачев_Раменки',
		'МСК Мухачев_Кропоткинская-Воробьевы',
		'МСК Мухачев Кропоткинская',
		'МСК Мухачев Добрынинская',
		'МСК Мухачев Академическая',
		'МСК Мухачев_Тропарёво',
		'МСК Мухачев_Тропарёво-Озёрная',
		'МСК Мухачев запад Единый оператор',
		'МСК Мухачев Калужская',
		'МСК Мухачев Аннино',
		'МСК Мухачев Аннино-Севастопольская',
		'МСК Мухачев Ясенево',
		'МСК Мухачев Лужники-Воробьевы'
		
    ],
    engineer: [
        'МУВ_МСК Корецкий САО',
        'МУВ_МСК Корецкий СВАО',
        'МУВ_МСК Корецкий ЦАО',
        'ИНЖ_МСК Корецкий САО',
        'ИНЖ_МСК Корецкий СВАО',
		'Мухачев ЮЗАО мув/инж',
		'ЗАО_Мув-инж_Молодежная',
		'ЗАО -инж_Общая',
		'ЗАО_Мув-инж_Водный',
		'ЗАО_Мув-инж_сити',
		'ЗАО_Мув-инж_Строгино',
		'Иващук ЮВАО мув/инж',
		'Юг ВАО  мув инж',
		'ОБЩ. МСК Якубов ВАО  мув инж',
		'Иващук ЮВАО мув/инж',
		'Спец_Проект_Москва_Катки',
		'САО_ПОЛНАЯ_МСК КОРЕЦКИЙ САО'
		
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
        return normalized;
    }

    if (/^ИНЖ_МСК\s+Корецкий\s+/i.test(normalized)) {
        return normalized;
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
