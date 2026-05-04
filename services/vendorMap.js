function normalizeName(name) {
    if (!name) return '';
    return String(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

// Список вендеров (добавьте всех нужных)
const vendorList = [
    { name: "Дмитрий Заславский", vendor: "ТД" },
    { name: "Максим Гнётов", vendor: "ТД" },
    { name: "Константин Машков", vendor: "ТД" },
    { name: "Тимур Турлов", vendor: "ТД" },
    { name: "Сергей Кондрацкий", vendor: "ТД" },
    { name: "Роман Сверкунов", vendor: "ТД" },
    { name: "Алиса Назирова", vendor: "ТД" },
    { name: "Дмитрий Пузынин", vendor: "ТД" },
    { name: "Рашит Абдуллин", vendor: "ТД" },
    { name: "Владислав Стройлов", vendor: "ТД" },
    { name: "Андрей Монат", vendor: "ТД" },
    { name: "Лев Колесниченко", vendor: "ТД" },
    { name: "Артур Хачатуров", vendor: "ТД" },
    { name: "Фёдор Юхнев", vendor: "ТД" },
    { name: "Артур Байгильдин", vendor: "ТД" },
    { name: "Матвей Федоров", vendor: "ТД" },
    { name: "Александр Никитин", vendor: "ТД" },
    { name: "Анастасия Ильина", vendor: "ТД" },
    { name: "Роман Погребняк", vendor: "ТД" },
    { name: "Лев Данилов", vendor: "ТД" },
    { name: "Кирилл Хорьговский", vendor: "ТД" },
    { name: "Дмитрий Георгиев", vendor: "ТД" },
    { name: "Валерий Белоусов", vendor: "ТД" },
    { name: "Дмитрий Кокин", vendor: "ТД" },
    { name: "Алексей Елисеев", vendor: "ТД" },
    { name: "Евгений Исаенко", vendor: "ТД" },
    { name: "Полина Золотова", vendor: "ТД" },
    { name: "Алексей Кошман", vendor: "ТД" },
    { name: "Леонид Добровольский", vendor: "ТД" },
    { name: "Дмитрий Феоктистов", vendor: "ТД" },
    { name: "Егор Хлыстов", vendor: "ТД" },
    { name: "Елена Ипполитова", vendor: "ТД" },
    { name: "Ваагн Долинян", vendor: "ТД" },
    { name: "Алексей Горлов", vendor: "ТД" },
    { name: "Олег Сокуренко", vendor: "ТД" },
    { name: "Дмитрий Муравьёв", vendor: "ТД" },
    { name: "Сергей Мухлынин", vendor: "ТД" },
    { name: "Михаил Серегин", vendor: "ТД" },
    { name: "Кристиан Сареу", vendor: "ТД" },
    { name: "Глеб Витязев", vendor: "ТД" },
    { name: "Максим Киселев", vendor: "ТД" },
    { name: "Александр Гнучий", vendor: "ТД" },
    { name: "Никита Гнучий", vendor: "ТД" },
    { name: "Даниил Чернопольский", vendor: "ТД" },
    { name: "Игорь Одинцов", vendor: "ТД" },
    { name: "Евгений Казанов", vendor: "ТД" },
    { name: "Савелий Смирнов", vendor: "ТД" },
    { name: "Сергей Золотков", vendor: "ТД" },
    { name: "Александр Спиридонов", vendor: "ТД" },
    { name: "Алексей Николаенко", vendor: "ТД" },
    { name: "Владислав Баткаев", vendor: "ТД" },
    { name: "Владислав Родионов", vendor: "ТД" },
    { name: "Худаярхан Сабиров", vendor: "ТД" },
    { name: "Владимир Улыбышев", vendor: "ТД" },
    { name: "Кэтэлин Варзарь", vendor: "ТД" },
    { name: "Эмин Бабазаде", vendor: "ТД" },
    { name: "Ибрагим Гаджиев", vendor: "ТД" },
    { name: "Александр Иванов", vendor: "ТД" },
    { name: "Данила Белякович", vendor: "ТД" },
    { name: "Всеволод Елин", vendor: "ТД" },
    { name: "Игорь Колпаков", vendor: "ТД" },
    { name: "Дмитрий Жуков", vendor: "ТД" },
    { name: "Никита Третьяков", vendor: "ТД" },
    { name: "Глеб Филимонов", vendor: "ТД" },
    { name: "Иван Шаповалов", vendor: "ТД" },
    { name: "Александр Виноградов", vendor: "ТД" },
    { name: "Роман Славков", vendor: "ТД" },
    { name: "Раджабов Гюльмагомед", vendor: "ТД" },
    { name: "Иван Хохлов", vendor: "ТД" },
    { name: "Инна Лемиш-Боярина", vendor: "ТД" },
    { name: "Богдан Бачурин", vendor: "ТД" },
    { name: "Александр Дашин", vendor: "ТД" },
    { name: "Роман Михайлов", vendor: "ТД" },
    { name: "Орхан Аскеров", vendor: "ТД" },
    { name: "Дмитрий Лагутин", vendor: "ТД" },
    { name: "Павел Шишкин", vendor: "ТД" },
    { name: "Сергей Веденеев", vendor: "ТД" },
    { name: "Алексей Морковин", vendor: "ТД" },
    { name: "Александр Полетаев", vendor: "ТД" },
    { name: "Юрий Стариков", vendor: "ТД" },
    { name: "Дима Аристов", vendor: "ТД" },
    { name: "Сулайман Сатимкулов", vendor: "ТД" },
    { name: "Евгений Енцов", vendor: "ТД" },
    { name: "Александр Пинчук", vendor: "ТД" },
    { name: "Алексей Харитонов", vendor: "ТД" },
    { name: "Евгений Давыдов", vendor: "ТД" },
    { name: "Александр Терентьев", vendor: "ТД" },
    { name: "Олег Назаров", vendor: "ТД" },
    { name: "Владислав Громов", vendor: "ТД" },
    { name: "Владислав Асеев", vendor: "ТД" },
    { name: "Илья Антонов", vendor: "ТД" }
];



// Точечные переопределения по ФИО (приоритетнее базового списка)
const vendorOverrides = [
    ['Евгений Енцов', 'СИВИ'],
    ['Александр Виноградов', 'СИВИ'],
    ['Александр Дашин', 'СИВИ'],
    ['Александр Полетаев', 'СИВИ'],
    ['Александр Спиридонов', 'СИВИ'],
    ['Александр Терентьев', 'СИВИ'],
    ['Алексей Горлов', 'СИВИ'],
    ['Алексей Морковин', 'СИВИ'],
    ['Алексей Харитонов', 'СИВИ'],
    ['Валерий Белоусов', 'СИВИ'],
    ['Глеб Витязев', 'СИВИ'],
    ['Данила Белякович', 'СИВИ'],
    ['Дима Аристов', 'СИВИ'],
    ['Дмитрий Жуков', 'СИВИ'],
    ['Дмитрий Кокин', 'СИВИ'],
    ['Евгений Давыдов', 'СИВИ'],
    ['Евгений Казанов', 'СИВИ'],
    ['Елена Ипполитова', 'СИВИ'],
    ['Иван Шаповалов', 'СИВИ'],
    ['Игорь Одинцов', 'СИВИ'],
    ['Михаил Серегин', 'СИВИ'],
    ['Олег Назаров', 'СИВИ'],
    ['Орхан Аскеров', 'СИВИ'],
    ['Роман Славков', 'СИВИ'],
    ['Сергей Веденеев', 'СИВИ'],

    ['Владислав Баткаев', 'ИП'],
    ['Владислав Родионов', 'ИП'],
    ['Худаярхан Сабиров', 'ИП'],
    ['Всеволод Елин', 'ИП'],
    ['Александр Иванов', 'ИП'],
    ['Александр Гнучий', 'ИП'],
    ['Никита Гнучий', 'ИП'],
    ['Лев Колесниченко', 'ИП'],
    ['Сергей Мухлынин', 'ИП'],
    ['Юрий Стариков', 'ИП'],
    ['Савелий Смирнов', 'ИП']
];

const VENDOR_MAP = new Map();

for (const item of vendorList) {
    const normalized = normalizeName(item.name);
    VENDOR_MAP.set(normalized, item.vendor);
    
    const parts = item.name.split(' ');
    if (parts.length >= 2) {
        const shortName = `${parts[0]} ${parts[1]}`;
        const normalizedShort = normalizeName(shortName);
        if (!VENDOR_MAP.has(normalizedShort)) {
            VENDOR_MAP.set(normalizedShort, item.vendor);
        }
    }
}

for (const [name, vendor] of vendorOverrides) {
    VENDOR_MAP.set(normalizeName(name), vendor);
}

function findVendor(fio) {
    if (!fio) return '';

    const normalized = normalizeName(fio);
    const direct = VENDOR_MAP.get(normalized);
    if (direct) return direct;

    const parts = normalized.split(' ').filter(Boolean);
    if (parts.length >= 2) {
        const short = `${parts[0]} ${parts[1]}`;
        const byShort = VENDOR_MAP.get(short);
        if (byShort) return byShort;

        const reversed = `${parts[1]} ${parts[0]}`;
        const byReversed = VENDOR_MAP.get(reversed);
        if (byReversed) return byReversed;
    }

    return '';
}

module.exports = { findVendor, normalizeName };