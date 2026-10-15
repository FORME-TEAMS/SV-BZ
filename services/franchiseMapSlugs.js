const saved = require('../config/franchiseMapSlugs.json');
const transliteration = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
function latinName(name) {
  return String(name || '').toLowerCase().split('').map(char => transliteration[char] ?? char).join('').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120).replace(/-+$/g, '') || 'franshiza';
}
function mapSlugs(rows, stored = saved) {
  const used = new Set(['franchises', 'addresses', 'msk', 'spb', 'sochi', 'moscow']);
  for (const row of rows) for (const alias of row.aliases || []) if (/^[a-z0-9-]+$/.test(alias)) used.add(alias);
  const slugs = new Map();
  for (const [id, slug] of Object.entries(stored)) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || used.has(slug)) throw new Error('Повтор или некорректный адрес карты: ' + slug);
    slugs.set(id, slug); used.add(slug);
  }
  // Stored addresses never change on renaming. New rows are allocated in ID
  // order, so duplicate names receive deterministic readable numeric suffixes.
  for (const row of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
    if (slugs.has(row.id)) continue;
    const base = latinName(row.name); let slug = base, suffix = 2;
    while (used.has(slug)) slug = base + '-' + suffix++;
    slugs.set(row.id, slug); used.add(slug);
  }
  return rows.map(row => ({ ...row, mapSlug: slugs.get(row.id) }));
}
module.exports = { latinName, mapSlugs };
