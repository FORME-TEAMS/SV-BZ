(function(){
  const api = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  function today() { return new Date().toISOString().slice(0, 10); }
  function setStatus(text, type = '') { const el = byId('locationBookingAdminStatus'); if (el) { el.textContent = text; el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim(); } }
  function fmtDate(date) { return date ? new Date(`${String(date).slice(0,10)}T00:00:00`).toLocaleDateString('ru-RU') : '—'; }
  function render(rows) {
    const body = byId('locationBookingAdminBody');
    if (!body) return;
    if (!rows.length) { body.innerHTML = '<tr><td colspan="5">Записей нет</td></tr>'; return; }
    body.innerHTML = rows.map((row) => `<tr><td>${escapeHtml(fmtDate(row.date))}</td><td><b>${escapeHtml(row.fullname)}</b></td><td>${escapeHtml(row.location)}</td><td>${escapeHtml(row.zoneName)}</td><td>${escapeHtml(row.createdAt || '—')}</td></tr>`).join('');
  }
  async function load() {
    const from = byId('locationBookingAdminFrom')?.value || today();
    const days = byId('locationBookingAdminDays')?.value || '30';
    setStatus('Загружаем записи...', 'loading');
    const data = await api(`/api/location-bookings?from=${encodeURIComponent(from)}&days=${encodeURIComponent(days)}`);
    render(data.bookings || []);
    setStatus(`Записей: ${(data.bookings || []).length}`, 'success');
  }
  byId('locationBookingAdminFrom').value = today();
  byId('locationBookingAdminRefresh')?.addEventListener('click', () => load().catch((error) => setStatus(error.message, 'error')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => load().catch((error) => setStatus(error.message, 'error'))); else load().catch((error) => setStatus(error.message, 'error'));
})();
