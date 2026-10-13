const { DEFAULT_CITY_SCOPE, listCities, normalizeCityName, cityKey } = require('./reportFormCityDirectory');

function activeCityNames() {
  return listCities().filter((city) => city.isActive !== false).map((city) => city.name);
}

function knownCityKeySet() {
  return new Set(activeCityNames().map(cityKey));
}

function classifyCityValue(value, options = {}) {
  const defaultCity = options.defaultCity || DEFAULT_CITY_SCOPE[0];
  const knownKeys = options.knownCityKeys || knownCityKeySet();
  const rawCity = String(value || '').trim();
  if (!rawCity) return { reason: 'missing_city', city: defaultCity, normalizedCity: defaultCity, action: 'assign_default_city' };
  const normalizedCity = normalizeCityName(rawCity);
  if (!knownKeys.has(cityKey(normalizedCity))) return { reason: 'unknown_city', city: rawCity, normalizedCity: rawCity, action: 'manual_review' };
  if (normalizedCity !== rawCity) return { reason: 'city_alias', city: rawCity, normalizedCity, action: 'normalize_alias' };
  return { reason: 'valid_city', city: rawCity, normalizedCity, action: 'keep' };
}

function createReasonCounts() {
  return { missing_city: 0, city_alias: 0, unknown_city: 0, valid_city: 0 };
}

function buildCityValueDiagnostics(rows = [], cityGetter = (row) => row?.city, options = {}) {
  const reasons = createReasonCounts();
  const samples = { missing_city: [], city_alias: [], unknown_city: [] };
  const maxSamples = Number.isFinite(Number(options.maxSamples)) ? Math.max(0, Number(options.maxSamples)) : 25;
  const knownKeys = options.knownCityKeys || knownCityKeySet();
  const defaultCity = options.defaultCity || DEFAULT_CITY_SCOPE[0];

  for (const row of Array.isArray(rows) ? rows : []) {
    const classification = classifyCityValue(cityGetter(row), { knownCityKeys: knownKeys, defaultCity });
    reasons[classification.reason] = (reasons[classification.reason] || 0) + 1;
    if (samples[classification.reason] && samples[classification.reason].length < maxSamples) {
      samples[classification.reason].push({ id: row?.id || null, city: classification.city, normalizedCity: classification.normalizedCity, fio: row?.fio || '' });
    }
  }

  return {
    totalRows: Array.isArray(rows) ? rows.length : 0,
    reasons,
    samples,
  };
}

module.exports = {
  activeCityNames,
  knownCityKeySet,
  classifyCityValue,
  buildCityValueDiagnostics,
};

