// Compatibility names for existing routes/DB columns. Identities are UUIDs.
const directory = require('./franchiseDirectory');
function compatibilityRecord(row) {
  return { ...row, key: row.id, name: row.id, label: row.name, displayName: row.name };
}
function listCities(options = {}) { return directory.listFranchisees(options).map(compatibilityRecord); }
function addCity(payload = {}, options = {}) {
  const id = payload.id || payload.franchisee_id || payload.key;
  if (directory.listFranchisees(options).some((row) => row.id === id)) throw new Error('Франшиза уже есть');
  return compatibilityRecord(directory.saveFranchisee(id, payload, options));
}
function updateCity(id, payload = {}, options = {}) {
  id = directory.resolveFranchiseeId(id);
  if (!directory.listFranchisees(options).some((row) => row.id === id)) throw new Error('Франшиза не найдена');
  return compatibilityRecord(directory.saveFranchisee(id, payload, options));
}
module.exports = {
  DEFAULT_CITY_SCOPE: [directory.DEFAULT_FRANCHISEE_ID], listCities, addCity, updateCity,
  setCityActive: (id, isActive, options) => updateCity(id, { isActive }, options),
  cityFolderCode: directory.franchiseeFolderCode, cityDirectoryPath: directory.directoryPath,
  clearCityDirectoryCache: () => {},
  resolveCity: directory.resolveFranchiseeId, normalizeCityName: directory.resolveFranchiseeId,
  normalizeCityScope: directory.normalizeFranchiseeScope, cityKey: directory.resolveFranchiseeId
};
