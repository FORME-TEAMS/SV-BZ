const DEFAULT_CITY_SCOPE = ['Москва'];

const DEFAULT_CITIES = [
  { key: 'moscow', name: 'Москва', aliases: ['москва', 'мск', 'moscow', 'msk', 'москва г.'], isActive: true },
  { key: 'saint-petersburg', name: 'Санкт-Петербург', aliases: ['санкт-петербург', 'санкт петербург', 'спб', 'питер', 'st petersburg', 'saint petersburg', 'spb'], isActive: true },
  { key: 'kazan', name: 'Казань', aliases: ['казань', 'kazan'], isActive: true },
  { key: 'yekaterinburg', name: 'Екатеринбург', aliases: ['екатеринбург', 'екб', 'yekaterinburg', 'ekaterinburg', 'ekb'], isActive: true },
  { key: 'novosibirsk', name: 'Новосибирск', aliases: ['новосибирск', 'novosibirsk', 'нск'], isActive: true },
];

function baseCityKey(value) {
  return String(value || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/[.,]/g, '').replace(/\s+/g, ' ');
}

function listCities() {
  return DEFAULT_CITIES.map((city) => ({ ...city, aliases: [...city.aliases] }));
}

function resolveCity(value) {
  const normalized = baseCityKey(value);
  if (!normalized) return '';
  const match = DEFAULT_CITIES.find((city) => city.isActive && (baseCityKey(city.name) === normalized || city.aliases.some((alias) => baseCityKey(alias) === normalized)));
  return match?.name || String(value || '').trim();
}

function normalizeCityName(city) {
  return resolveCity(city);
}

function cityKey(city) {
  return baseCityKey(resolveCity(city));
}

function normalizeCityScope(cities = null, role = 'viewer') {
  if (role === 'admin' && (cities === null || cities === undefined || cities === '')) return [];
  let parsed = cities;
  if (typeof cities === 'string') {
    try { parsed = JSON.parse(cities); } catch (e) { parsed = cities.split(','); }
  }
  const values = Array.isArray(parsed) ? parsed : [];
  const unique = [...new Set(values.map(normalizeCityName).filter(Boolean))];
  if (!unique.length && role !== 'admin') return [...DEFAULT_CITY_SCOPE];
  return unique;
}

module.exports = {
  DEFAULT_CITY_SCOPE,
  listCities,
  resolveCity,
  normalizeCityName,
  normalizeCityScope,
  cityKey
};
