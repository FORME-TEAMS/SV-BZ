const { franchiseeName, resolveFranchiseeId } = require('./franchiseDirectory');
function cityScopeLabel(scope = [], allCitiesLabel = 'Все франшизы') {
  return Array.isArray(scope) && scope.length ? scope.map(franchiseeName).join(', ') : allCitiesLabel;
}

function cityMeta({ scope = [], cityFilter = '', allCities = [], allCitiesLabel = 'Все франшизы' } = {}) {
  const normalizedScope = Array.isArray(scope) ? scope : [];
  const normalizedFilter = resolveFranchiseeId(cityFilter);
  const normalizedAllCities = Array.isArray(allCities) ? allCities : [];
  const meta = {
    cityScope: normalizedScope,
    cityScopeLabel: (normalizedFilter ? franchiseeName(normalizedFilter) : '') || cityScopeLabel(normalizedScope, allCitiesLabel),
    franchiseeId: normalizedFilter,
    franchiseeScope: normalizedScope,
    cityFilter: normalizedFilter
  };
  if (normalizedAllCities.length) meta.allCities = normalizedAllCities;
  return meta;
}

module.exports = {
  cityScopeLabel,
  cityMeta
};

