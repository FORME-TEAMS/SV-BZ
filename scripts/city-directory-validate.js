#!/usr/bin/env node
const { listCities, normalizeCityName, cityKey } = require('../services/cityDirectory');

const args = new Set(process.argv.slice(2));
const json = args.has('--json');

function buildValidation() {
  const cities = listCities();
  const keyOwners = new Map();
  const aliasOwners = new Map();
  const duplicateKeys = [];
  const duplicateAliases = [];
  const inactiveCities = [];
  const invalidResolutions = [];

  for (const city of cities) {
    const key = String(city.key || '').trim();
    if (!city.isActive) inactiveCities.push(city.name);
    if (keyOwners.has(key)) duplicateKeys.push({ key, cities: [keyOwners.get(key), city.name] });
    keyOwners.set(key, city.name);

    const probes = [city.name, ...(Array.isArray(city.aliases) ? city.aliases : [])];
    for (const probe of probes) {
      const normalizedProbe = cityKey(probe);
      if (aliasOwners.has(normalizedProbe) && aliasOwners.get(normalizedProbe) !== city.name) {
        duplicateAliases.push({ alias: probe, normalizedAlias: normalizedProbe, cities: [aliasOwners.get(normalizedProbe), city.name] });
      }
      aliasOwners.set(normalizedProbe, city.name);
      if (city.isActive !== false && normalizeCityName(probe) !== city.name) {
        invalidResolutions.push({ city: city.name, alias: probe, resolved: normalizeCityName(probe) });
      }
    }
  }

  const errors = duplicateKeys.length + duplicateAliases.length + invalidResolutions.length;
  return {
    ok: errors === 0,
    totalCities: cities.length,
    activeCities: cities.filter((city) => city.isActive !== false).map((city) => city.name),
    inactiveCities,
    duplicateKeys,
    duplicateAliases,
    invalidResolutions,
    errors,
  };
}

const report = buildValidation();
if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`City directory validation: ${report.ok ? 'OK' : 'FAILED'}`);
  console.log(`Active cities: ${report.activeCities.join(', ') || '—'}`);
  console.log(`Duplicate keys: ${report.duplicateKeys.length}`);
  console.log(`Duplicate aliases: ${report.duplicateAliases.length}`);
  console.log(`Invalid resolutions: ${report.invalidResolutions.length}`);
}
process.exit(report.ok ? 0 : 1);
