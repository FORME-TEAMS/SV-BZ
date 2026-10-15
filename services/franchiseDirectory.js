const fs = require('fs');
const path = require('path');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_FRANCHISEE_ID = '76663cd1-710b-490f-aabc-997660fee3f7';
const legacy = {
  '76663cd1-710b-490f-aabc-997660fee3f7': { folderCode: 'msk', aliases: ['Москва', 'мск', 'moscow', 'msk', 'москва г.', 'московская область', 'мо', 'moscow region'] },
  '77058ee0-dccc-4341-96bd-0d2f13951df4': { folderCode: 'spb', aliases: ['Санкт-Петербург', 'санкт петербург', 'спб', 'питер', 'st petersburg', 'saint petersburg', 'spb'] },
  'd6292266-0163-443d-ba68-ae5250b15fe2': { folderCode: 'sochi', aliases: ['Сочи', 'sochi'] }
};
const clean = (value) => String(value ?? '').trim().toLowerCase().replace(/ё/g, 'е');
const defaults = fs.readFileSync(path.join(__dirname, '../config/franchisees.tsv'), 'utf8')
  .trimEnd().split(/\r?\n/).map((line) => {
    const [id, name = ''] = line.split('\t');
    if (!UUID.test(id)) throw new Error('Некорректный ID франшизы в справочнике');
    return { id, name: name || 'Без франшизы', isActive: id !== '00000000-0000-0000-0000-000000000000', folderCode: legacy[id]?.folderCode || id, aliases: legacy[id]?.aliases || [], timezone: 'Europe/Moscow', modules: {} };
  });
if (new Set(defaults.map((row) => row.id)).size !== defaults.length) throw new Error('Повтор ID франшизы');
function directoryPath(options = {}) {
  return options.filePath || process.env.FRANCHISE_DIRECTORY_PATH || path.join(__dirname, '../data/franchisees.json');
}
function configured(options = {}) {
  const file = directoryPath(options);
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(data) ? data : data.franchisees || [];
}
let directoryCache = { key: '', rows: [], byId: new Map(), byFolder: new Map() };
function cachedDirectory(options = {}) {
  const file = directoryPath(options);
  const stat = fs.existsSync(file) ? fs.statSync(file) : null;
  const key = file + ':' + (stat ? stat.size + ':' + stat.mtimeMs + ':' + stat.ctimeMs : 'missing');
  if (directoryCache.key === key) return directoryCache;

  const byId = new Map(defaults.map((row) => [row.id, { ...row }]));
  for (const row of configured(options)) {
    if (!UUID.test(row.id || '')) throw new Error('Франшиза должна иметь UUID');
    byId.set(clean(row.id), { ...byId.get(clean(row.id)), ...row, id: clean(row.id) });
  }
  const rows = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  directoryCache = { key, rows, byId, byFolder: new Map(rows.map((row) => [row.folderCode, row.id])) };
  return directoryCache;
}
function franchiseeNameResolver(options = {}) {
  const directory = cachedDirectory(options);
  return value => directory.byId.get(resolveFranchiseeId(value))?.name || String(value || '');
}
function listFranchisees(options = {}) {
  return cachedDirectory(options).rows.map((row) => ({ ...row, aliases: [...(row.aliases || [])], modules: { ...(row.modules || {}) } }));
}
// Only explicit historical city aliases are accepted during migration.
// Display names are deliberately not identifiers.
function resolveFranchiseeId(value) {
  const id = clean(value);
  if (!id) return '';
  if (UUID.test(id)) return id;
  return defaults.find((row) => row.aliases.some((alias) => clean(alias) === id))?.id || id;
}
function franchiseeName(value) {
  const id = resolveFranchiseeId(value);
  return cachedDirectory().byId.get(id)?.name || String(value || '');
}
function franchiseeFolderCode(value) {
  const id = resolveFranchiseeId(value || DEFAULT_FRANCHISEE_ID);
  if (!UUID.test(id)) throw new Error('Укажите ID франшизы');
  return cachedDirectory().byId.get(id)?.folderCode || id;
}
function franchiseeIdForDataDir(dataDir) {
  const code = path.basename(dataDir || '').toLowerCase();
  return cachedDirectory().byFolder.get(code) || (cachedDirectory().byId.has(code) ? code : '');
}
function normalizeFranchiseeScope(values, role = 'viewer') {
  const explicit = !(values === null || values === undefined || values === '');
  if (!explicit) return role === 'admin' ? [] : [DEFAULT_FRANCHISEE_ID];
  if (typeof values === 'string') {
    try { values = JSON.parse(values); } catch (_) { values = values.split(','); }
  }
  if (!Array.isArray(values)) return ['__no_franchisee_access__'];
  if (!values.length) return [];
  const normalized = [...new Set(values.map(resolveFranchiseeId).filter(Boolean))];
  return normalized.length ? normalized : ['__no_franchisee_access__'];
}
function saveFranchisee(id, updates, options = {}) {
  id = clean(id);
  if (!UUID.test(id)) throw new Error('Укажите корректный UUID франшизы');
  const current = listFranchisees(options).find((row) => row.id === id);
  const name = String(updates.name ?? current?.name ?? '').trim();
  if (!name) throw new Error('Укажите название франшизы');
  const folderCode = updates.folderCode || current?.folderCode || id;
  if (!/^[a-z0-9-]+$/i.test(folderCode)) throw new Error('Некорректный код папки');
  if (current && folderCode !== current.folderCode && options.dataDir && fs.existsSync(path.join(options.dataDir, current.folderCode))) throw new Error('Нельзя менять папку существующих данных');
  if (listFranchisees(options).some((row) => row.id !== id && row.folderCode === folderCode)) throw new Error('Код папки уже используется');
  const row = { ...current, ...updates, id, name, folderCode, updatedAt: new Date().toISOString() };
  const rows = configured(options).filter((entry) => clean(entry.id) !== id).concat(row);
  const file = directoryPath(options);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ franchisees: rows }, null, 2) + '\n');
  return row;
}
module.exports = { franchiseeNameResolver, UUID, DEFAULT_FRANCHISEE_ID, listFranchisees, resolveFranchiseeId, franchiseeName, franchiseeFolderCode, franchiseeIdForDataDir, normalizeFranchiseeScope, saveFranchisee, directoryPath };
