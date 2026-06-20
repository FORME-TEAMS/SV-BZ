function cityScopeLabel(scope = [], allCitiesLabel = 'Все города') {
  return Array.isArray(scope) && scope.length ? scope.join(', ') : allCitiesLabel;
}

function cityMeta({ scope = [], cityFilter = '', allCitiesLabel = 'Все города' } = {}) {
  const normalizedScope = Array.isArray(scope) ? scope : [];
  const normalizedFilter = String(cityFilter || '').trim();
  return {
    cityScope: normalizedScope,
    cityScopeLabel: normalizedFilter || cityScopeLabel(normalizedScope, allCitiesLabel),
    cityFilter: normalizedFilter
  };
}

module.exports = {
  cityScopeLabel,
  cityMeta
};
