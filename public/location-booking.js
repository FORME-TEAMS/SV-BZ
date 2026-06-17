(function(){
  const api = (url, options = {}) => window.apiClient.json(url, options);
  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  let availability = { days: [] };
  let locationBookingCityMeta = { cityScopeLabel: 'Москва', cityFilter: 'Москва' };

  function locationBookingCityLabel() {
    return locationBookingCityMeta.cityScopeLabel || locationBookingCityMeta.cityFilter || 'Москва';
  }
  function updateLocationBookingCityMeta(data = {}) {
    locationBookingCityMeta = {
      cityScope: data.cityScope || locationBookingCityMeta.cityScope || ['Москва'],
      cityScopeLabel: data.cityScopeLabel || data.cityFilter || locationBookingCityMeta.cityScopeLabel || 'Москва',
      cityFilter: data.cityFilter || locationBookingCityMeta.cityFilter || 'Москва',
    };
  }
  function setStatus(text, type = '') {
    const el = byId('locationBookingStatus');
    if (!el) return;
    el.textContent = text;
    el.className = `nrp-table-status ${type ? `is-${type}` : ''}`.trim();
  }
  function dateLabel(date) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', weekday: 'short' });
  }
  function selectedDay() {
    const date = byId('locationBookingDate')?.value || '';
    return availability.days.find((day) => day.date === date) || availability.days[0] || { locations: [] };
  }
  function renderDateSelect() {
    const select = byId('locationBookingDate');
    if (!select) return;
    select.innerHTML = availability.days.map((day) => `<option value="${escapeHtml(day.date)}">${escapeHtml(dateLabel(day.date))} · ${day.locations.length} свободно</option>`).join('');
  }
  function renderLocationSelect() {
    const select = byId('locationBookingLocation');
    const day = selectedDay();
    if (!select) return;
    if (!day.locations.length) {
      select.innerHTML = '<option value="">Нет свободных локаций</option>';
      select.disabled = true;
      byId('locationBookingSubmit').disabled = true;
      return;
    }
    select.disabled = false;
    byId('locationBookingSubmit').disabled = false;
    select.innerHTML = day.locations.map((location) => `<option value="${escapeHtml(location.fullName)}">${escapeHtml(location.name)}</option>`).join('');
  }
  function renderDays() {
    const wrap = byId('locationBookingDays');
    if (!wrap) return;
    wrap.innerHTML = availability.days.map((day) => `
      <article class="location-booking-day">
        <h3>${escapeHtml(dateLabel(day.date))}</h3>
        <div>${day.locations.length ? day.locations.map((location) => `<button type="button" data-date="${escapeHtml(day.date)}" data-zone="${escapeHtml(location.fullName)}">${escapeHtml(location.name)}</button>`).join('') : '<span class="location-booking-empty">Свободных локаций нет</span>'}</div>
      </article>`).join('');
    wrap.querySelectorAll('[data-date][data-zone]').forEach((button) => button.addEventListener('click', () => {
      byId('locationBookingDate').value = button.dataset.date;
      renderLocationSelect();
      byId('locationBookingLocation').value = button.dataset.zone;
      byId('locationBookingFullname').focus();
    }));
  }
  function render() { renderDateSelect(); renderLocationSelect(); renderDays(); }
  async function loadAvailability() {
    setStatus('Загружаем свободные локации...', 'loading');
    availability = await api('/api/public/location-bookings/availability?days=14');
    updateLocationBookingCityMeta(availability);
    render();
    setStatus(`Выберите дату, локацию и укажите ФИО · город: ${locationBookingCityLabel()}`, 'success');
  }
  async function submitBooking() {
    const fullname = byId('locationBookingFullname')?.value || '';
    const date = byId('locationBookingDate')?.value || '';
    const zoneName = byId('locationBookingLocation')?.value || '';
    if (!fullname.trim()) throw new Error('Укажите ФИО');
    if (!date || !zoneName) throw new Error('Выберите дату и локацию');
    setStatus('Сохраняем запись...', 'loading');
    const result = await api('/api/public/location-bookings', { method: 'POST', body: { fullname, date, zoneName } });
    updateLocationBookingCityMeta(result);
    setStatus(`Готово: ${result.booking.fullname} записан(а) на ${result.booking.location} · город: ${locationBookingCityLabel()}`, 'success');
    byId('locationBookingFullname').value = '';
    await loadAvailability();
  }
  byId('locationBookingDate')?.addEventListener('change', renderLocationSelect);
  byId('locationBookingSubmit')?.addEventListener('click', () => submitBooking().catch((error) => setStatus(error.message, 'error')));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => loadAvailability().catch((error) => setStatus(error.message, 'error'))); else loadAvailability().catch((error) => setStatus(error.message, 'error'));
})();
