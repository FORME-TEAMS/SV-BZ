// Franchise scopes are translated only at the boundary of the legacy city form.
// Public configuration, submitted city values and stored form data remain cities.
const auth = require('./authService');
const { normalizeCityName, cityKey, listCities } = require('./reportFormCityDirectory');
const franchiseCities = new Map([
  ['76663cd1-710b-490f-aabc-997660fee3f7', 'Москва'],
  ['77058ee0-dccc-4341-96bd-0d2f13951df4', 'Санкт-Петербург'],
  ['d6292266-0163-443d-ba68-ae5250b15fe2', 'Сочи']
]);
function cityScopeForQuery(user) {
  return auth.cityScopeForQuery(user).map((value) => franchiseCities.get(value) || normalizeCityName(value));
}
function canAccessCity(user, city) {
  if (!listCities().some((entry) => entry.isActive !== false && cityKey(entry.name) === cityKey(city))) return false;
  const scope = cityScopeForQuery(user);
  return !scope.length || scope.some((value) => cityKey(value) === cityKey(city));
}
function filterRowsByUserCity(user, rows = [], getter = (row) => row?.city) {
  const scope = cityScopeForQuery(user);
  if (!scope.length) return rows;
  const allowed = new Set(scope.map(cityKey));
  return rows.filter((row) => allowed.has(cityKey(getter(row))));
}
function reportCityForFranchise(value) { return franchiseCities.get(value) || normalizeCityName(value); }
module.exports = { reportCityForFranchise, canAccessCity, cityScopeForQuery, filterRowsByUserCity };
