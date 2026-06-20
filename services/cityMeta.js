function cityScopeLabel(scope = [], allCitiesLabel = 'Все города') {
  return Array.isArray(scope) && scope.length ? scope.join(', ') : allCitiesLabel;
}

function cityMeta({ scope = [], cityFilter = '', allCities = [], allCitiesLabel = 'Все города' } = {}) {
  const normalizedScope = Array.isArray(scope) ? scope : [];
  const normalizedFilter = String(cityFilter || '').trim();
  const normalizedAllCities = Array.isArray(allCities) ? allCities : [];
  const meta = {
    cityScope: normalizedScope,
    cityScopeLabel: normalizedFilter || cityScopeLabel(normalizedScope, allCitiesLabel),
    cityFilter: normalizedFilter
  };
  if (normalizedAllCities.length) meta.allCities = normalizedAllCities;
  return meta;
}

module.exports = {
  cityScopeLabel,
  cityMeta
};
