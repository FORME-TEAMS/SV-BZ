// The public report form keeps its original city directory, independently of franchises.
const fs = require('fs');
const path = require('path');

const DEFAULT_CITY_SCOPE = ['Москва'];

const DEFAULT_CITY_FOLDER_CODES = new Map([
  ['москва', 'msk'],
  ['санкт-петербург', 'spb'],
  ['сочи', 'sochi']
]);

const configuredCitiesCache = new Map();

const DEFAULT_CITIES = [
  { key: 'moscow', name: 'Москва', aliases: ['москва', 'мск', 'moscow', 'msk', 'москва г.', 'московская область', 'мо', 'moscow region'], isActive: true },
  { key: 'saint-petersburg', name: 'Санкт-Петербург', aliases: ['санкт-петербург', 'санкт петербург', 'спб', 'питер', 'st petersburg', 'saint petersburg', 'spb'], isActive: true },
  { key: 'sochi', name: 'Сочи', aliases: ['сочи', 'sochi'], isActive: true },
];

function baseCityKey(value) {
  return String(value || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/[.,]/g, '').replace(/\s+/g, ' ');
}

function cityDirectoryPath(options = {}) {
  return options.filePath || process.env.CITY_DIRECTORY_PATH || path.join(__dirname, '../data/cities.json');
}

function folderCodeForCityRecord(city = {}) {
  if (city.folderCode) return citySlug(city.folderCode);
  const normalized = baseCityKey(city.name);
  return DEFAULT_CITY_FOLDER_CODES.get(normalized) || citySlug(city.key || city.name);
}

function cloneCity(city) {
  return {
    ...city,
    aliases: Array.isArray(city.aliases) ? [...city.aliases] : [],
    modules: city.modules && typeof city.modules === 'object' && !Array.isArray(city.modules) ? { ...city.modules } : {},
    folderCode: folderCodeForCityRecord(city)
  };
}

function normalizeConfiguredCities(cities) {
  if (!Array.isArray(cities)) return [];
  return cities.map((city) => ({
    key: String(city.key || city.name || '').trim(),
    name: String(city.name || '').trim(),
    folderCode: city.folderCode ? citySlug(city.folderCode) : citySlug(city.key || city.name),
    aliases: Array.isArray(city.aliases) ? city.aliases.map((alias) => String(alias || '').trim()).filter(Boolean) : [],
    isActive: city.isActive !== false,
    timezone: String(city.timezone || 'Europe/Moscow').trim() || 'Europe/Moscow',
    modules: city.modules && typeof city.modules === 'object' && !Array.isArray(city.modules) ? { ...city.modules } : {},
    createdAt: city.createdAt || null,
    updatedAt: city.updatedAt || null,
    createdBy: city.createdBy || '',
    updatedBy: city.updatedBy || ''
  })).filter((city) => city.name);
}

function readConfiguredCities(options = {}) {
  const filePath = cityDirectoryPath(options);
  if (!fs.existsSync(filePath)) return [];
  try {
    const stat = fs.statSync(filePath);
    const cached = configuredCitiesCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.cities.map(cloneCity);
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8') || '{}');
    const cities = normalizeConfiguredCities(Array.isArray(parsed) ? parsed : parsed.cities);
    configuredCitiesCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, cities });
    return cities.map(cloneCity);
  } catch (error) {
    console.error('⚠️ Не удалось прочитать список городов:', error.message);
    return [];
  }
}

function mergedCities(options = {}) {
  const byName = new Map();
  DEFAULT_CITIES.forEach((city) => byName.set(baseCityKey(city.name), cloneCity(city)));
  readConfiguredCities(options).forEach((city) => {
    const key = baseCityKey(city.name);
    const current = byName.get(key);
    byName.set(key, current ? { ...current, ...city, aliases: [...new Set([...(current.aliases || []), ...(city.aliases || [])])], isActive: city.isActive !== false } : cloneCity(city));
  });
  return Array.from(byName.values());
}

function listCities(options = {}) {
  return mergedCities(options).map((city) => cloneCity({ ...city, folderCode: folderCodeForCityRecord(city) }));
}

function cityFolderCode(value = '') {
  const resolved = resolveCity(value || 'Москва');
  const normalized = baseCityKey(resolved);
  const city = listCities().find((item) => baseCityKey(item.name) === normalized);
  return folderCodeForCityRecord(city || { name: resolved, key: resolved });
}

function writeConfiguredCities(cities, options = {}) {
  const filePath = cityDirectoryPath(options);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const normalized = normalizeConfiguredCities(cities);
  fs.writeFileSync(filePath, `${JSON.stringify({ cities: normalized }, null, 2)}\n`);
  const stat = fs.statSync(filePath);
  configuredCitiesCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, cities: normalized });
  return filePath;
}

function citySlug(value) {
  return baseCityKey(value).replace(/[^a-zа-я0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'city';
}

function clearCityDirectoryCache(filePath = '') {
  if (filePath) configuredCitiesCache.delete(filePath);
  else configuredCitiesCache.clear();
}

function addCity({ name = '', key = '', folderCode = '', aliases = [], isActive = true, timezone = 'Europe/Moscow', modules = {}, createdBy = '' } = {}, options = {}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Укажите название города');
  const cleanAliases = Array.isArray(aliases) ? aliases.map((alias) => String(alias || '').trim()).filter(Boolean) : [];
  const cleanKey = citySlug(key || folderCode || cleanName);
  const cleanFolderCode = citySlug(folderCode || cleanKey);
  const all = listCities(options);
  const newNames = new Set([cleanName, ...cleanAliases].map(baseCityKey));
  if (all.some((city) => newNames.has(baseCityKey(city.name)) || (city.aliases || []).some((alias) => newNames.has(baseCityKey(alias))))) throw new Error('Такой город или алиас уже есть');
  if (all.some((city) => citySlug(city.key || city.name) === cleanKey || city.folderCode === cleanFolderCode)) throw new Error('Такой код папки уже используется');
  const configured = readConfiguredCities(options);
  const now = new Date().toISOString();
  const city = {
    key: cleanKey,
    name: cleanName,
    folderCode: cleanFolderCode,
    aliases: cleanAliases,
    isActive: isActive !== false,
    timezone: String(timezone || 'Europe/Moscow').trim() || 'Europe/Moscow',
    modules: modules && typeof modules === 'object' && !Array.isArray(modules) ? { ...modules } : {},
    createdAt: now,
    updatedAt: now,
    createdBy: String(createdBy || options.createdBy || '').trim()
  };
  configured.push(city);
  writeConfiguredCities(configured, options);
  return cloneCity(city);
}

function cityIdentityMatches(city = {}, identifier = '') {
  const normalized = baseCityKey(identifier);
  const slug = citySlug(identifier);
  return baseCityKey(city.name) === normalized
    || baseCityKey(city.key) === normalized
    || citySlug(city.key || city.name) === slug
    || city.folderCode === slug;
}

function configuredCityRecordForUpdate(identifier = '', configured = [], options = {}) {
  const currentIndex = configured.findIndex((city) => cityIdentityMatches(city, identifier));
  if (currentIndex >= 0) return { city: configured[currentIndex], index: currentIndex };
  const existing = listCities(options).find((city) => cityIdentityMatches(city, identifier));
  if (!existing) throw new Error('Город не найден');
  return { city: existing, index: -1 };
}

function assertUniqueCityRecord(updated, all = [], original = {}) {
  const newNames = new Set([updated.name, ...(updated.aliases || [])].map(baseCityKey));
  const originalKeys = new Set([original.name, original.key, original.folderCode].map((value) => String(value || '')).filter(Boolean).flatMap((value) => [baseCityKey(value), citySlug(value)]));
  const duplicate = all.some((city) => {
    const sameCity = originalKeys.has(baseCityKey(city.name)) || originalKeys.has(baseCityKey(city.key)) || originalKeys.has(city.folderCode);
    if (sameCity) return false;
    return newNames.has(baseCityKey(city.name))
      || (city.aliases || []).some((alias) => newNames.has(baseCityKey(alias)))
      || city.folderCode === updated.folderCode
      || citySlug(city.key || city.name) === updated.key;
  });
  if (duplicate) throw new Error('Такой город, алиас или код папки уже есть');
}

function updateCity(identifier = '', updates = {}, options = {}) {
  const configured = readConfiguredCities(options);
  const { city: current, index } = configuredCityRecordForUpdate(identifier, configured, options);
  const now = new Date().toISOString();
  const currentFolderCode = folderCodeForCityRecord(current);
  const nextFolderCode = updates.folderCode !== undefined ? citySlug(updates.folderCode) : currentFolderCode;
  if (options.dataDir && nextFolderCode !== currentFolderCode) {
    const currentDir = path.join(options.dataDir, currentFolderCode);
    if (fs.existsSync(currentDir) && fs.readdirSync(currentDir).length) throw new Error('Нельзя менять код папки города, пока в папке уже есть данные');
  }
  const updated = normalizeConfiguredCities([{
    ...current,
    ...updates,
    name: updates.name !== undefined ? updates.name : current.name,
    key: updates.key !== undefined ? citySlug(updates.key) : (current.key || citySlug(current.name)),
    folderCode: nextFolderCode,
    aliases: updates.aliases !== undefined ? updates.aliases : (current.aliases || []),
    isActive: updates.isActive !== undefined ? updates.isActive !== false : current.isActive !== false,
    timezone: updates.timezone !== undefined ? updates.timezone : (current.timezone || 'Europe/Moscow'),
    modules: updates.modules !== undefined ? updates.modules : (current.modules || {}),
    createdAt: current.createdAt || now,
    updatedAt: now,
    createdBy: current.createdBy || '',
    updatedBy: updates.updatedBy || options.updatedBy || ''
  }])[0];
  if (!updated?.name) throw new Error('Укажите название города');
  assertUniqueCityRecord(updated, listCities(options), current);
  if (index >= 0) configured[index] = updated;
  else configured.push(updated);
  writeConfiguredCities(configured, options);
  return cloneCity(updated);
}

function setCityActive(identifier = '', isActive = true, options = {}) {
  return updateCity(identifier, { isActive: isActive !== false, updatedBy: options.updatedBy }, options);
}

function resolveCity(value) {
  const normalized = baseCityKey(value);
  if (!normalized) return '';
  const match = listCities().find((city) => city.isActive && (baseCityKey(city.name) === normalized || city.aliases.some((alias) => baseCityKey(alias) === normalized)));
  return match?.name || String(value || '').trim();
}

function normalizeCityName(city) {
  return resolveCity(city);
}

function cityKey(city) {
  return baseCityKey(resolveCity(city));
}

function normalizeCityScope(cities = null, role = 'viewer') {
  const hasExplicitScope = !(cities === null || cities === undefined || cities === '');
  if (role === 'admin' && !hasExplicitScope) return [];
  if (!hasExplicitScope) return [...DEFAULT_CITY_SCOPE];
  let parsed = cities;
  if (typeof cities === 'string') {
    try { parsed = JSON.parse(cities); } catch (e) { parsed = cities.split(','); }
  }
  const values = Array.isArray(parsed) ? parsed : [];
  return [...new Set(values.map(normalizeCityName).filter(Boolean))];
}

module.exports = {
  DEFAULT_CITY_SCOPE,
  listCities,
  addCity,
  updateCity,
  setCityActive,
  cityFolderCode,
  cityDirectoryPath,
  clearCityDirectoryCache,
  resolveCity,
  normalizeCityName,
  normalizeCityScope,
  cityKey
};

