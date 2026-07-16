(function(){
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const STORAGE_KEY = 'polygonNeonMapNumbers';
  let neonItems = readNeonItems();

  function setStatus(text, type = '') {
    const el = byId('polygonNeonMapStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }
  function normalizeNumber(value = '') {
    return String(value || '').trim().replace(/\.0+$/, '').replace(/\D+/g, '').replace(/^0+(?=\d)/, '');
  }
  function normalizeColor(value = '#ef123d') {
    const color = String(value || '').trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color : '#ef123d';
  }
  function normalizeStoredItem(item) {
    if (typeof item === 'string' || typeof item === 'number') return { number: normalizeNumber(item), color: '#ef123d' };
    return { number: normalizeNumber(item?.number || item?.displayNumber), color: normalizeColor(item?.color) };
  }
  function readNeonItems() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]').map(normalizeStoredItem).filter((item) => item.number);
    } catch (_) {
      return [];
    }
  }
  function saveNeonItems() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(neonItems));
  }
  function renderList() {
    const list = byId('polygonNeonMapList');
    const count = byId('polygonNeonMapCount');
    if (count) count.textContent = `${neonItems.length} аппаратов`;
    if (!list) return;
    if (!neonItems.length) {
      list.innerHTML = '<div class="polygon-neon-admin-empty">Пока нет подсвеченных аппаратов.</div>';
      return;
    }
    list.innerHTML = neonItems.map((item) => `
      <div class="polygon-neon-admin-row">
        <span class="polygon-neon-admin-swatch" style="background:${escapeHtml(item.color)};color:${escapeHtml(item.color)}"></span>
        <b>${escapeHtml(item.number)}</b>
        <code>${escapeHtml(item.color)}</code>
        <button class="nrp-btn secondary" type="button" data-delete-neon="${escapeHtml(item.number)}">Удалить</button>
      </div>
    `).join('');
    list.querySelectorAll('[data-delete-neon]').forEach((button) => button.addEventListener('click', () => deleteNeonItem(button.dataset.deleteNeon)));
  }
  function addNeonItem() {
    const input = byId('polygonNeonMapNumber');
    const colorInput = byId('polygonNeonMapColor');
    const number = normalizeNumber(input?.value || '');
    const color = normalizeColor(colorInput?.value || '#ef123d');
    if (!number) return setStatus('Введите номер аппарата', 'error');
    const existingIndex = neonItems.findIndex((item) => item.number === number);
    const next = { number, color };
    if (existingIndex >= 0) neonItems[existingIndex] = next;
    else neonItems.push(next);
    saveNeonItems();
    if (input) input.value = '';
    setStatus(`Аппарат ${number} будет подсвечен на /polygon-stats-map`, 'success');
    renderList();
  }
  function deleteNeonItem(number) {
    neonItems = neonItems.filter((item) => item.number !== normalizeNumber(number));
    saveNeonItems();
    setStatus('Подсветка удалена', 'success');
    renderList();
  }
  function clearNeonItems() {
    neonItems = [];
    saveNeonItems();
    setStatus('Список подсветки очищен', 'success');
    renderList();
  }

  byId('polygonNeonMapAdd')?.addEventListener('click', addNeonItem);
  byId('polygonNeonMapNumber')?.addEventListener('keydown', (event) => { if (event.key === 'Enter') addNeonItem(); });
  byId('polygonNeonMapClear')?.addEventListener('click', clearNeonItems);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderList); else renderList();
})();
