let currentDate = getCurrentDate();
let currentRole = window.APP_ROLE === 'engineer' ? 'engineer' : 'courier';

// API базовый URL
const API_BASE = window.location.origin;

const DashboardModules = {
    loaders: {},
    actions: {},
    ui: {}
};

function getCurrentDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getDateOffset(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    const [year, month, day] = dateStr.split('-');
    const date = new Date(year, month - 1, day);
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

function openTelegram() {
    window.open('https://t.me/llifegoldll', '_blank');
}

function goToSalary() {
    window.location.href = '/salary';
}
function goToNrp() {
    window.location.href = '/nrp';
}

function isMskZone(zoneName) {
    const mskZones = ['Кузнецкий', 'Окружная', 'Сухаревская', 'Тверская', 'Тимирязевская', 'Медведково', 'Свиблово', 'Ховрино'];
    return mskZones.some(z => zoneName.includes(z));
}

function updatePageTitle() {
    const title = currentRole === 'courier' ? 'Расписание курьеров САО' : 'Расписание муверов/инженеров САО';
    const pageTitle = document.getElementById('pageTitle');
    if (pageTitle) pageTitle.textContent = title;
}

function getStatusClass(status) {
    const normalized = (status || '').trim().toLowerCase();
    if (normalized === 'завершён' || normalized === 'завершен') return 'status-completed';
    if (normalized === 'в работе' || normalized === 'в процессе') return 'status-in-progress';
    return '';
}

function getOverlappingZones(bookings) {
    const zoneCounts = new Map();

    bookings.forEach((booking) => {
        const zone = (booking.zoneFull || booking.zone || '').trim();
        if (!zone) return;
        zoneCounts.set(zone, (zoneCounts.get(zone) || 0) + 1);
    });

    const overlaps = new Set();
    zoneCounts.forEach((count, zone) => {
        if (count > 1) overlaps.add(zone);
    });

    return overlaps;
}

async function loadBookedZones(date) {
    try {
        const response = await fetch(`${API_BASE}/api/bookings/${date}?roleType=${currentRole}`);
        const bookings = await response.json();
        const filteredBookings = bookings;
        
        const overlappingZones = getOverlappingZones(filteredBookings);

        // Desktop Booked List
        const containerDesktop = document.getElementById('bookedListDesktop');
        if (filteredBookings.length === 0) {
            containerDesktop.innerHTML = '<div class="empty-state">✨ На этот день нет бронирований</div>';
        } else {
            containerDesktop.innerHTML = filteredBookings.map(booking => `
                <div class="zone-badge ${isMskZone(booking.zone) ? 'msk' : ''} ${overlappingZones.has(booking.zoneFull || booking.zone) ? 'overlap' : ''}" 
                     onclick="${isMskZone(booking.zone) ? 'openTelegram()' : 'return false'}">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/>
                        <circle cx="12" cy="7" r="4"/>
                    </svg>
                    ${escapeHtml(booking.fullname)} — 
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    ${escapeHtml(booking.zone)}
                </div>
            `).join('');
        }
        
        // Desktop Table
        const tableBody = document.getElementById('desktopTableBody');
        if (filteredBookings.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="4" class="empty-state">✨ На этот день нет бронирований</td></tr>';
        } else {
            tableBody.innerHTML = filteredBookings.map(booking => `
                <tr class="${overlappingZones.has(booking.zoneFull || booking.zone) ? 'overlap-row' : ''}">
                    <td>
                        <div class="desktop-status ${currentRole === 'engineer' ? getStatusClass(booking.status) : ''}">
                            <div class="status-dot ${currentRole === 'engineer' ? getStatusClass(booking.status) : ''}"></div>
                            <span>${escapeHtml(booking.status || 'Запланирован')}</span>
                        </div>
                    </td>
                    <td>
                        <div class="desktop-executor">
                            <div class="desktop-exec-name">${escapeHtml(booking.fullname)}</div>
                            <div class="desktop-exec-role">${currentRole === 'courier' ? 'Курьер' : 'Инженер'}</div>
                        </div>
                    </td>
                    <td>
                        <span class="booking-zone-cell ${isMskZone(booking.zone) ? 'msk' : ''}" 
                              onclick="${isMskZone(booking.zone) ? 'openTelegram()' : 'return false'}">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                                <line x1="16" y1="2" x2="16" y2="6"/>
                                <line x1="8" y1="2" x2="8" y2="6"/>
                                <line x1="3" y1="10" x2="21" y2="10"/>
                            </svg>
                            ${escapeHtml(booking.zone)}
                        </span>
                    </td>
                    <td>${formatDate(booking.date)}</td>
                </tr>
            `).join('');
        }
        
        // Mobile Booked List
        const mobileContainer = document.getElementById('mobileBookedList');
        if (filteredBookings.length === 0) {
            mobileContainer.innerHTML = '<div class="empty-state">✨ На этот день нет бронирований</div>';
        } else {
            mobileContainer.innerHTML = filteredBookings.map(booking => `
                <div class="list-item ${overlappingZones.has(booking.zoneFull || booking.zone) ? 'overlap-item' : ''}">
                    <div class="item-left">
                        <div class="status-dot ${currentRole === 'engineer' ? getStatusClass(booking.status) : ''}"></div>
                        <div class="status-text">${escapeHtml(booking.status || 'Запланирован')}</div>
                    </div>
                    <div class="item-right">
                        <div class="exec-name">${escapeHtml(booking.fullname)}</div>
                        <div class="exec-role">${escapeHtml(booking.zone)}</div>
                    </div>
                </div>
            `).join('');
        }
    } catch (error) {
        console.error('Ошибка:', error);
        const errorMsg = '<div class="empty-state">❌ Ошибка загрузки данных</div>';
        const elemDesktop = document.getElementById('bookedListDesktop');
        if (elemDesktop) elemDesktop.innerHTML = errorMsg;
        const elemTable = document.getElementById('desktopTableBody');
        if (elemTable) elemTable.innerHTML = '<tr><td colspan="4" class="empty-state">❌ Ошибка загрузки</td></tr>';
        const elemMobile = document.getElementById('mobileBookedList');
        if (elemMobile) elemMobile.innerHTML = errorMsg;
    }
}

async function loadFreeZones() {
    const today = getCurrentDate();
    const tomorrow = getDateOffset(1);
    
    // Обновляем отображение дат
    const todayDateSpan = document.getElementById('todayDate');
    const tomorrowDateSpan = document.getElementById('tomorrowDate');
    if (todayDateSpan) todayDateSpan.textContent = formatDate(today);
    if (tomorrowDateSpan) tomorrowDateSpan.textContent = formatDate(tomorrow);
    
    const mobileTodayDate = document.getElementById('mobileTodayDate');
    const mobileTomorrowDate = document.getElementById('mobileTomorrowDate');
    if (mobileTodayDate) mobileTodayDate.textContent = formatDate(today);
    if (mobileTomorrowDate) mobileTomorrowDate.textContent = formatDate(tomorrow);
    
    try {
        // Сегодня
        const responseToday = await fetch(`${API_BASE}/api/bookings/free-zones/${today}?roleType=${currentRole}`);
        const freeToday = await responseToday.json();
        
        const desktopFreeTodayCount = document.getElementById('freeTodayCount');
        const mobileFreeTodayCount = document.getElementById('mobileFreeTodayCount');
        if (desktopFreeTodayCount) desktopFreeTodayCount.textContent = freeToday.length;
        if (mobileFreeTodayCount) mobileFreeTodayCount.textContent = freeToday.length;
        
        const containerToday = document.getElementById('freeZonesToday');
        const mobileContainerToday = document.getElementById('mobileFreeZonesToday');
        
        if (freeToday.length === 0) {
            const emptyMsg = '<div class="empty-state">🎉 Все зоны заняты</div>';
            if (containerToday) containerToday.innerHTML = emptyMsg;
            if (mobileContainerToday) mobileContainerToday.innerHTML = emptyMsg;
        } else {
            const zonesHtml = freeToday.map(zone => `
                <div class="zone-badge free ${isMskZone(zone) ? 'msk' : ''}" 
                     onclick="${isMskZone(zone) ? 'openTelegram()' : 'return false'}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"stroke-width="2">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    ${escapeHtml(zone)}
                </div>
            `).join('');
            if (containerToday) containerToday.innerHTML = zonesHtml;
            if (mobileContainerToday) mobileContainerToday.innerHTML = zonesHtml;
        }
        
        // Завтра
        const responseTomorrow = await fetch(`${API_BASE}/api/bookings/free-zones/${tomorrow}?roleType=${currentRole}`);
        const freeTomorrow = await responseTomorrow.json();
        
        const desktopFreeTomorrowCount = document.getElementById('freeTomorrowCount');
        const mobileFreeTomorrowCount = document.getElementById('mobileFreeTomorrowCount');
        if (desktopFreeTomorrowCount) desktopFreeTomorrowCount.textContent = freeTomorrow.length;
        if (mobileFreeTomorrowCount) mobileFreeTomorrowCount.textContent = freeTomorrow.length;
        
        const containerTomorrow = document.getElementById('freeZonesTomorrow');
        const mobileContainerTomorrow = document.getElementById('mobileFreeZonesTomorrow');
        
        if (freeTomorrow.length === 0) {
            const emptyMsg = '<div class="empty-state">🎉 Все зоны заняты</div>';
            if (containerTomorrow) containerTomorrow.innerHTML = emptyMsg;
            if (mobileContainerTomorrow) mobileContainerTomorrow.innerHTML = emptyMsg;
        } else {
            const zonesHtml = freeTomorrow.map(zone => `
                <div class="zone-badge free ${isMskZone(zone) ? 'msk' : ''}" 
                     onclick="${isMskZone(zone) ? 'openTelegram()' : 'return false'}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    ${escapeHtml(zone)}
                </div>
            `).join('');
            if (containerTomorrow) containerTomorrow.innerHTML = zonesHtml;
            if (mobileContainerTomorrow) mobileContainerTomorrow.innerHTML = zonesHtml;
        }
        
        updateLastUpdateTime();
    } catch (error) {
        console.error('Ошибка:', error);
        const errorMsg = '<div class="empty-state">❌ Ошибка загрузки свободных зон</div>';
        const freeTodayDiv = document.getElementById('freeZonesToday');
        const freeTomorrowDiv = document.getElementById('freeZonesTomorrow');
        if (freeTodayDiv) freeTodayDiv.innerHTML = errorMsg;
        if (freeTomorrowDiv) freeTomorrowDiv.innerHTML = errorMsg;
    }
}



async function loadAllExecutors() {
    const desktopContainer = document.getElementById('allExecutorsDesktop');
    const mobileContainer = document.getElementById('allExecutorsMobile');
    if (!desktopContainer && !mobileContainer) return;

    try {
        const response = await fetch(`${API_BASE}/api/bookings/executors/all?roleType=${currentRole}`);
        const executors = await response.json();

        const html = executors.length === 0
            ? '<div class="empty-state">Нет доступных исполнителей</div>'
            : executors.map((name) => `<div class="zone-badge">${escapeHtml(name)}</div>`).join('');

        if (desktopContainer) desktopContainer.innerHTML = html;
        if (mobileContainer) mobileContainer.innerHTML = html;
    } catch (error) {
        const errorHtml = '<div class="empty-state">❌ Ошибка загрузки исполнителей</div>';
        if (desktopContainer) desktopContainer.innerHTML = errorHtml;
        if (mobileContainer) mobileContainer.innerHTML = errorHtml;
    }
}

function renderFreeZonesList(container, zones) {
    if (!container) return;
    if (!zones || zones.length === 0) {
        container.innerHTML = '<div class="empty-state">🎉 Все зоны заняты</div>';
        return;
    }
    container.innerHTML = zones.map(zone => `
        <div class="zone-badge free ${isMskZone(zone) ? 'msk' : ''}" onclick="${isMskZone(zone) ? 'openTelegram()' : 'return false'}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            ${escapeHtml(zone)}
        </div>`).join('');
}

async function loadFreeZonesForSelectedDate(date) {
    const selectedFreeDate = document.getElementById('selectedDateFreeDisplay');
    if (selectedFreeDate) selectedFreeDate.textContent = formatDate(date);
    const container = document.getElementById('freeZonesSelectedDesktop');
    if (!container) return;
    try {
        const response = await fetch(`${API_BASE}/api/bookings/free-zones/${date}?roleType=${currentRole}`);
        const freeZones = await response.json();
        renderFreeZonesList(container, freeZones);
    } catch (error) {
        container.innerHTML = '<div class="empty-state">❌ Ошибка загрузки свободных зон</div>';
    }
}

function updateLastUpdateTime() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const lastUpdateSpan = document.getElementById('lastUpdate');
    if (lastUpdateSpan) lastUpdateSpan.innerHTML = `🕐 ${timeStr}`;
}

function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

DashboardModules.actions.refreshAll = function refreshAll() {
    loadBookedZones(currentDate);
    loadFreeZones();
    loadFreeZonesForSelectedDate(currentDate);
    loadAllExecutors();
}

DashboardModules.actions.setCurrentDate = function setCurrentDate(date) {
    currentDate = date;
    const selectedDateDisplay = document.getElementById('selectedDateDisplay');
    if (selectedDateDisplay) selectedDateDisplay.textContent = formatDate(currentDate);
    
    const dateInputDesktop = document.getElementById('dateInputDesktop');
    const dateInputMobile = document.getElementById('dateInputMobile');
    if (dateInputDesktop) dateInputDesktop.value = currentDate;
    if (dateInputMobile) dateInputMobile.value = currentDate;
    
    loadBookedZones(currentDate);
    loadFreeZonesForSelectedDate(currentDate);
    loadAllExecutors();
}

DashboardModules.actions.setRole = function setRole(role) {
    currentRole = role;
    updatePageTitle();
    loadBookedZones(currentDate);
    loadFreeZonesForSelectedDate(currentDate);
    loadAllExecutors();
    
    // Закрываем подменю
    const desktopMenu = document.getElementById('desktopSlotsMenu');
    const mobileMenu = document.getElementById('mobileSlotsMenu');
    if (desktopMenu) desktopMenu.classList.remove('open');
    if (mobileMenu) mobileMenu.classList.remove('open');
    
    // Закрываем мобильное меню
    const mobileSidebar = document.getElementById('mobileSidebar');
    const mobileOverlay = document.getElementById('mobileSidebarOverlay');
    if (mobileSidebar) mobileSidebar.classList.remove('open');
    if (mobileOverlay) mobileOverlay.classList.remove('open');
}

// Desktop Submenu
const desktopSlotsMenu = document.getElementById('desktopSlotsMenu');
if (desktopSlotsMenu) {
    desktopSlotsMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        desktopSlotsMenu.classList.toggle('open');
    });
    
    const submenuItems = desktopSlotsMenu.querySelectorAll('.submenu-item');
    submenuItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            const role = item.getAttribute('data-role');
            DashboardModules.actions.setRole(role);
        });
    });
}

// Mobile Sidebar
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const mobileSidebar = document.getElementById('mobileSidebar');
const mobileSidebarOverlay = document.getElementById('mobileSidebarOverlay');
const closeSidebar = document.getElementById('closeSidebar');

if (mobileMenuBtn) {
    mobileMenuBtn.addEventListener('click', () => {
        if (mobileSidebar) mobileSidebar.classList.add('open');
        if (mobileSidebarOverlay) mobileSidebarOverlay.classList.add('open');
    });
}

if (closeSidebar) {
    closeSidebar.addEventListener('click', () => {
        if (mobileSidebar) mobileSidebar.classList.remove('open');
        if (mobileSidebarOverlay) mobileSidebarOverlay.classList.remove('open');
    });
}

if (mobileSidebarOverlay) {
    mobileSidebarOverlay.addEventListener('click', () => {
        if (mobileSidebar) mobileSidebar.classList.remove('open');
        if (mobileSidebarOverlay) mobileSidebarOverlay.classList.remove('open');
    });
}

// Mobile Submenu
const mobileSlotsMenu = document.getElementById('mobileSlotsMenu');
if (mobileSlotsMenu) {
    mobileSlotsMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        mobileSlotsMenu.classList.toggle('open');
    });
    
    const mobileSubmenuItems = mobileSlotsMenu.querySelectorAll('.mobile-submenu-item');
    mobileSubmenuItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.stopPropagation();
            const role = item.getAttribute('data-role');
            DashboardModules.actions.setRole(role);
        });
    });
}

// Event Listeners
const refreshBtnDesktop = document.getElementById('refreshBtnDesktop');
const refreshBtnMobile = document.getElementById('refreshBtnMobile');
if (refreshBtnDesktop) refreshBtnDesktop.addEventListener('click', DashboardModules.actions.refreshAll);
if (refreshBtnMobile) refreshBtnMobile.addEventListener('click', DashboardModules.actions.refreshAll);

const todayFilterDesktop = document.getElementById('todayFilterDesktop');
const todayFilterMobile = document.getElementById('todayFilterMobile');
if (todayFilterDesktop) todayFilterDesktop.addEventListener('click', () => DashboardModules.actions.setCurrentDate(getCurrentDate()));
if (todayFilterMobile) todayFilterMobile.addEventListener('click', () => DashboardModules.actions.setCurrentDate(getCurrentDate()));

const tomorrowFilterDesktop = document.getElementById('tomorrowFilterDesktop');
const tomorrowFilterMobile = document.getElementById('tomorrowFilterMobile');
if (tomorrowFilterDesktop) tomorrowFilterDesktop.addEventListener('click', () => DashboardModules.actions.setCurrentDate(getDateOffset(1)));
if (tomorrowFilterMobile) tomorrowFilterMobile.addEventListener('click', () => DashboardModules.actions.setCurrentDate(getDateOffset(1)));

const dateInputDesktop = document.getElementById('dateInputDesktop');
const dateInputMobile = document.getElementById('dateInputMobile');
if (dateInputDesktop) dateInputDesktop.addEventListener('change', (e) => DashboardModules.actions.setCurrentDate(e.target.value));
if (dateInputMobile) dateInputMobile.addEventListener('change', (e) => DashboardModules.actions.setCurrentDate(e.target.value));

const navTelegram = document.getElementById('navTelegram');
const sidebarTelegram = document.getElementById('sidebarTelegram');
const mobileTelegram = document.getElementById('mobileTelegram');
const navSalary = document.getElementById('navSalary');
const mobileSalary = document.getElementById('mobileSalary');
const navNrp = document.getElementById('navNrp');
const mobileNrp = document.getElementById('mobileNrp');

if (navTelegram) navTelegram.addEventListener('click', openTelegram);
if (sidebarTelegram) sidebarTelegram.addEventListener('click', openTelegram);
if (navSalary) navSalary.addEventListener('click', goToSalary);
if (mobileSalary) mobileSalary.addEventListener('click', goToSalary);
if (navNrp) navNrp.addEventListener('click', goToNrp);
if (mobileNrp) mobileNrp.addEventListener('click', goToNrp);
if (mobileTelegram) {
    mobileTelegram.addEventListener('click', () => {
        openTelegram();
        if (mobileSidebar) mobileSidebar.classList.remove('open');
        if (mobileSidebarOverlay) mobileSidebarOverlay.classList.remove('open');
    });
}

// Initialization
const selectedDateDisplay = document.getElementById('selectedDateDisplay');
if (selectedDateDisplay) selectedDateDisplay.textContent = formatDate(currentDate);
if (dateInputDesktop) dateInputDesktop.value = currentDate;
if (dateInputMobile) dateInputMobile.value = currentDate;

updatePageTitle();
loadBookedZones(currentDate);
loadFreeZones();
loadFreeZonesForSelectedDate(currentDate);

// Автообновление каждые 60 секунд
setInterval(() => {
    loadBookedZones(currentDate);
    loadFreeZones();
    loadFreeZonesForSelectedDate(currentDate);
    loadAllExecutors();
}, 60000);

console.log('✅ Приложение запущено');
console.log('📱 Поддерживаются мобильные и десктоп устройства');
console.log('🔒 API использует: ' + API_BASE);
console.log('💰 Страница зарплаты: /salary');
