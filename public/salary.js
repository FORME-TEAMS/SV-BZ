    const salaryState = { currentFile: null, currentReportData: null, expandedRows: new Set(), cityScopeLabel: 'Все франшизы' };
    // Общие функции
    function openTelegram() {
        window.open('https://t.me/llifegoldll', '_blank');
    }

    function goToSlots(role) {
        if (role) {
            localStorage.setItem('selectedRole', role);
        }
        window.location.href = '/';
    }

    function navSlotsNrp() {
        window.location.href = '/';
    }
	    function navSalaryNrp() {
        window.location.href = '/salary';
    }
	    function goToNrp() {
        window.location.href = '/nrp';
    }
    function handleFile(file, calculateBtn, uploadArea) {
        const validation = window.SalaryEvents.validateSalaryFile(file);
        if (!validation.valid) {
            calculateBtn.disabled = true;
            AppUI.notify(validation.message, 'warning');
            return;
        }
        salaryState.currentFile = file;
        calculateBtn.disabled = false;
        uploadArea.classList.add('is-file-ready');
        setTimeout(() => uploadArea.classList.remove('is-file-ready'), 1000);
        renderSalaryCityPreviewForAll();
    }

    function toggleDetails(fio) {
        if (salaryState.expandedRows.has(fio)) {
            salaryState.expandedRows.delete(fio);
        } else {
            salaryState.expandedRows.add(fio);
        }
        // Перерисовываем таблицу
        if (salaryState.currentReportData) {
            displayResults(salaryState.currentReportData, document.getElementById('resultsContainerDesktop'), false);
        }
    }

    function getDailyDetailsHtml(emp) {
        if (!emp.dailyData || emp.dailyData.length === 0) {
            return '<div class="daily-details"><div class="daily-title">Нет данных по дням</div></div>';
        }

        // Сортируем даты по убыванию
        const sortedDaily = [...emp.dailyData].sort((a, b) => {
            const [da, ma, ya] = a.date.split('.');
            const [db, mb, yb] = b.date.split('.');
            return new Date(yb, mb - 1, db) - new Date(ya, ma - 1, da);
        });

        return `
            <div class="daily-details">
                <div class="daily-title">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                    Детализация по дням
                </div>
                <div class="daily-grid">
                    ${sortedDaily.map(day => `
                        <div class="daily-card">
                            <div class="daily-date">
                                <span>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                                        <line x1="16" y1="2" x2="16" y2="6"/>
                                        <line x1="8" y1="2" x2="8" y2="6"/>
                                        <line x1="3" y1="10" x2="21" y2="10"/>
                                    </svg>
                                    ${day.date}
                                </span>
                                <span>${day.sum.toLocaleString()} ₽</span>
                            </div>
                            <div class="daily-stats">
                                ${day.courierCount > 0 ? `<div class="daily-stat courier">📦 Курьер: ${day.courierCount}</div>` : ''}
                                ${day.engineeringCount > 0 ? `<div class="daily-stat engineering">🔧 ИНЖ: ${day.engineeringCount}</div>` : ''}
                                ${day.moverCount > 0 ? `<div class="daily-stat mover">📦 МУВ: ${day.moverCount}</div>` : ''}
                                ${day.iotCount > 0 ? `<div class="daily-stat iot">🌐 IoT: ${day.iotCount}</div>` : ''}
                                ${day.removedPointsCount > 0 ? `<div class="daily-stat removed">🗑️ Удалено по таймингу: ${day.removedPointsCount}</div>` : ''}
                            </div>
                            <div class="daily-sum">
                                Итого за день: ${day.sum.toLocaleString()} ₽
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        `;
    }

    async function calculateSalary(interval, fileType, city, calculateBtn, statsContainer, resultsContainer, isMobile = false) {
        if (!salaryState.currentFile) return;

        const validation = window.SalaryEvents.validateSalaryFile(salaryState.currentFile);
        if (!validation.valid) {
            AppUI.notify(validation.message, 'warning');
            window.SalaryRender.renderSalaryEmptyState(resultsContainer, validation.message);
            return;
        }

        resultsContainer.innerHTML = `<div class="loading-state">⏳ Рассчитываем зарплату...<br>${renderSalaryCityPreviewHtml(city, fileType, salaryState.currentFile)}</div>`;

        try {
            const uploadAction = () => window.SalaryApi.uploadSalaryFile({ file: salaryState.currentFile, interval, fileType, city, onProgress: progress => { if (calculateBtn) calculateBtn.textContent = `Рассчитываем: ${Number(progress.percent || 0)}%`; } });
            const data = window.AppRuntime?.withApiAction
                ? await window.AppRuntime.withApiAction(uploadAction, { button: calculateBtn, loadingText: 'Рассчитываем...' })
                : await uploadAction();

            if (data.success) {
                salaryState.currentReportData = data;
                salaryState.expandedRows.clear();
                displayStats(data.stats, statsContainer);
                displayResults(data, resultsContainer, isMobile);
            } else {
                throw new Error(data.error);
            }
        } catch (error) {
            window.SalaryRender.renderSalaryErrorState(resultsContainer, error);
        }
    }

    function cityScopeBadgeHtml(scopeLabel, details = '') {
        return `<span class="finance-city-scope-badge">Применённые франшизы: ${escapeHtml(scopeLabel)}${details}</span>`;
    }

    function salaryCityLabel(city = '') {
        return city ? city : 'все доступные франшизы';
    }

    function renderSalaryCityPreviewHtml(city = '', fileType = '', file = salaryState.currentFile) {
        const fileText = file?.name ? ` · файл: ${escapeHtml(file.name)}` : ' · файл ещё не выбран';
        const typeText = fileType ? ` · тип: ${escapeHtml(fileType)}` : '';
        const cityText = ` · предварительный фильтр: ${escapeHtml(salaryCityLabel(city))}`;
        return `<div class="salary-city-preview-note">${cityScopeBadgeHtml(salaryState.cityScopeLabel || 'Все франшизы', cityText + typeText + fileText)}</div>`;
    }

    function renderSalaryCityPreview(targetId, citySelect, fileTypeSelect) {
        const target = document.getElementById(targetId);
        if (!target) return;
        target.innerHTML = renderSalaryCityPreviewHtml(citySelect?.value || '', fileTypeSelect?.value || '', salaryState.currentFile);
    }

    function renderSalaryCityPreviewForAll() {
        renderSalaryCityPreview('salaryCityPreviewDesktop', document.getElementById('cityDesktop'), document.getElementById('fileTypeDesktop'));
        renderSalaryCityPreview('salaryCityPreviewMobile', document.getElementById('cityMobile'), document.getElementById('fileTypeMobile'));
    }

    async function loadSalaryCityScopeContext() {
        try {
            if (!window.apiClient?.json) return;
            const data = await window.apiClient.json('/api/me');
            const scope = Array.isArray(data?.user?.cityScope) ? data.user.cityScope.filter(Boolean) : [];
            salaryState.cityScopeLabel = scope.length ? scope.join(', ') : 'Все франшизы';
        } catch (_) {
            salaryState.cityScopeLabel = 'Все франшизы';
        } finally {
            renderSalaryCityPreviewForAll();
        }
    }

    function renderCityStats(data) {
        const cityStats = data?.cityStats || {};
        const scope = data?.cityScopeLabel || (Array.isArray(data?.cityScope) && data.cityScope.length ? data.cityScope.join(', ') : 'Все франшизы');
        const cityFilter = data?.cityFilter ? ` · фильтр: ${escapeHtml(window.Franchisees.label(data.cityFilter))}` : '';
        const filtered = Number(cityStats.filteredByCity || 0);
        const unknown = Number(cityStats.unknownCity || 0);
        const duplicates = Number(cityStats.duplicateSkipped || 0);
        const duplicateWindow = Number(cityStats.duplicateWindowMinutes || 0);
        const fraud = cityStats.fraud || {};
        const fraudTotal = Number(fraud.total || 0);
        const fraudMachineCount = Number(fraud.machineCount || 0);
        const fraudDetails = fraudTotal ? ` · фрод < ${Number(fraud.windowMinutes || 5)} мин: ${fraudTotal} задач / ${fraudMachineCount} аппаратов` : '';
        const details = `${cityFilter}${filtered ? ` · пропущено по другим франшизам: ${filtered}` : ''}${unknown ? ` · без франшизы: ${unknown}` : ''}${duplicates ? ` · удалено по таймингу ≤ ${duplicateWindow} мин: ${duplicates}` : ''}${fraudDetails}`;
        return `<div class="salary-source-info finance-city-scope-muted">${cityScopeBadgeHtml(scope, details)}</div>`;
    }

    function renderFraudStats(data) {
        const fraud = data?.cityStats?.fraud || {};
        const employees = Array.isArray(fraud.employees) ? fraud.employees : [];
        const total = Number(fraud.total || 0);
        if (!total || !employees.length) return '';
        const employeeList = employees.map((employee) => {
            const machines = Array.isArray(employee.machines) ? employee.machines : [];
            const machineList = machines.map((item) => {
                const examples = Array.isArray(item.examples) ? item.examples : [];
                const title = examples.map((example) => `${example.taskName || '—'} · ${example.durationMinutes} мин · ${example.createdAt || '—'} → ${example.completedAt || '—'}`).join('\n');
                return `<li title="${escapeHtml(title)}"><strong>${escapeHtml(item.machineId)}</strong><span>${Number(item.count || 0)} задач</span></li>`;
            }).join('');
            return `<article class="salary-fraud-employee"><h4>${escapeHtml(employee.fio || 'Без ФИО')} · ${Number(employee.total || 0)} задач / ${Number(employee.machineCount || machines.length)} аппаратов</h4><ul>${machineList}</ul></article>`;
        }).join('');
        return `<section class="salary-fraud-alert" role="alert"><div><strong>⚠️ Возможный фрод: задачи выполнены менее чем за ${Number(fraud.windowMinutes || 5)} минут от создания</strong><p>Найдено ${total} задач на ${Number(fraud.machineCount || 0)} аппаратах. Аппараты с @ и «Зарядная станция курьеров» исключены.</p></div>${employeeList}</section>`;
    }

    function displayStats(stats, container) {
        const hours = Math.floor(stats.totalExecutionTime / 60);
        const minutes = stats.totalExecutionTime % 60;
        const timeStr = hours > 0 ? `${hours}ч ${minutes}м` : `${minutes}м`;

        container.innerHTML = `
            <div class="salary-source-info">${window.SalaryRender.renderSalarySourceInfo(salaryState.currentReportData?.salarySettings, salaryState.currentReportData?.salarySettingsSource)}</div>
            ${renderCityStats(salaryState.currentReportData)}
            ${renderFraudStats(salaryState.currentReportData)}
            <div class="stats-salary">
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalEmployees}</div>
                    <div class="stat-salary-label">Сотрудников</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalShifts}</div>
                    <div class="stat-salary-label">Смен</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalEngineering}</div>
                    <div class="stat-salary-label">ИНЖ операции</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalMover}</div>
                    <div class="stat-salary-label">МУВ (полевые)</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalCourier || 0}</div>
                    <div class="stat-salary-label">КУРЬЕР (Загрузка/Выгрузка)</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalIot || 0}</div>
                    <div class="stat-salary-label">IoT операции</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${stats.totalSum.toLocaleString()} ₽</div>
                    <div class="stat-salary-label">Общая сумма</div>
                </div>
                <div class="stat-salary-card">
                    <div class="stat-salary-value">${timeStr}</div>
                    <div class="stat-salary-label">Общее время</div>
                </div>
            </div>
        `;
    }

    function displayResults(data, container, isMobile) {
        let employeesHtml = `
            <div class="table-salary-container">
                <div class="table-salary-wrapper">
                    <table class="salary-table" id="salaryTable">
                        <thead>
                            <tr>
                                <th></th>
                                <th>ФИО</th>
                                <th>Спец.</th>
                                <th>Вендер</th>
                                <th>Смен</th>
                                <th>ИНЖ</th>
                                <th>МУВ</th>
                                <th>КУРЬЕР</th>
                                <th>IoT</th>
                                <th>Удалено дублей</th>
                                <th>Время</th>
                                <th>Сумма</th>
                            </tr>
                        </thead>
                        <tbody>
        `;

        for (const emp of data.employees) {
            const hoursEmp = Math.floor(emp.totalExecutionTime / 60);
            const minutesEmp = emp.totalExecutionTime % 60;
            const timeStr = hoursEmp > 0 ? `${hoursEmp}ч ${minutesEmp}м` : `${minutesEmp}м`;
            const isExpanded = salaryState.expandedRows.has(emp.fio);

            let specShort = '';
            if (emp.specialization === 'engineering') specShort = 'ИНЖ';
            else if (emp.specialization === 'iot') specShort = 'IoT';
            else if (emp.specialization === 'courier') specShort = 'КУР';
            else specShort = 'МУВ';

            employeesHtml += `
                <tr class="employee-row" data-fio="${escapeHtml(emp.fio)}" >
                    <td class="expand-icon-cell">
                        <svg class="expand-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="9 18 15 12 9 6"/>
                        </svg>
                    </td>
                    <td><strong>${escapeHtml(emp.fio)}</strong></td>
                    <td>${specShort}</td>
                    <td>${emp.vendor || '—'}</td>
                    <td>${emp.shiftsCount}</td>
                    <td>${emp.engineeringOps}</td>
                    <td>${emp.moverOps}</td>
                    <td>${emp.courierOps || 0}</td>
                    <td>${emp.iotOps || 0}</td>
                    <td>${emp.removedPointsCount || 0}</td>
                    <td>${timeStr}</td>
                    <td><strong>${emp.totalSum.toLocaleString()} ₽</strong></td>
                </tr>
            `;

            if (isExpanded && emp.dailyData && emp.dailyData.length > 0) {
                employeesHtml += `
                    <tr class="details-row">
                        <td colspan="12" class="details-cell">
                            ${getDailyDetailsHtml(emp)}
                        </td>
                    </tr>
                `;
            }
        }

        employeesHtml += `
                        </tbody>
                    </table>
                </div>
                <button class="download-btn-salary" type="button" data-salary-download>📥 Скачать отчет CSV</button>
            </div>
        `;

        container.innerHTML = employeesHtml;
    }

    function downloadReport() {
        window.SalaryApi.downloadSalaryReport(salaryState.currentReportData);
    }

    function escapeHtml(str) {
        if (!str) return '';
        return String(str).replace(/[&<>"']/g, function(m) {
            if (m === '&') return '&amp;';
            if (m === '<') return '&lt;';
            if (m === '>') return '&gt;';
            if (m === '"') return '&quot;';
            if (m === "'") return '&#39;';
            return m;
        });
    }

    // ==================== DESKTOP ====================
    const uploadAreaDesktop = document.getElementById('uploadAreaDesktop');
    const fileInputDesktop = document.getElementById('fileInputDesktop');
    const calculateBtnDesktop = document.getElementById('calculateBtnDesktop');
    const statsContainerDesktop = document.getElementById('statsContainerDesktop');
    const resultsContainerDesktop = document.getElementById('resultsContainerDesktop');
    const intervalDesktop = document.getElementById('intervalDesktop');
    const fileTypeDesktop = document.getElementById('fileTypeDesktop');
    const cityDesktop = document.getElementById('cityDesktop');

    window.SalaryEvents.bindSalaryUploadArea(uploadAreaDesktop, fileInputDesktop, (file) => handleFile(file, calculateBtnDesktop, uploadAreaDesktop));
    [cityDesktop, fileTypeDesktop].forEach((element) => element?.addEventListener('change', renderSalaryCityPreviewForAll));

    if (calculateBtnDesktop) {
        calculateBtnDesktop.addEventListener('click', () => {
            const fileType = fileTypeDesktop.value;
            calculateSalary(intervalDesktop.value, fileType, cityDesktop?.value || '', calculateBtnDesktop, statsContainerDesktop, resultsContainerDesktop, false);
        });
    }

    // ==================== MOBILE ====================
    const uploadAreaMobile = document.getElementById('uploadAreaMobile');
    const fileInputMobile = document.getElementById('fileInputMobile');
    const calculateBtnMobile = document.getElementById('calculateBtnMobile');
    const statsContainerMobile = document.getElementById('statsContainerMobile');
    const resultsContainerMobile = document.getElementById('resultsContainerMobile');
    const intervalMobile = document.getElementById('intervalMobile');
    const fileTypeMobile = document.getElementById('fileTypeMobile');
    const cityMobile = document.getElementById('cityMobile');

    window.SalaryEvents.bindSalaryUploadArea(uploadAreaMobile, fileInputMobile, (file) => handleFile(file, calculateBtnMobile, uploadAreaMobile));
    [cityMobile, fileTypeMobile].forEach((element) => element?.addEventListener('change', renderSalaryCityPreviewForAll));

    if (calculateBtnMobile) {
        calculateBtnMobile.addEventListener('click', () => {
            const fileType = fileTypeMobile.value;
            calculateSalary(intervalMobile.value, fileType, cityMobile?.value || '', calculateBtnMobile, statsContainerMobile, resultsContainerMobile, true);
        });
    }
    renderSalaryCityPreviewForAll();
    loadSalaryCityScopeContext();

    document.addEventListener('click', (event) => {
        const employeeRow = event.target.closest('.employee-row[data-fio]');
        if (employeeRow) {
            toggleDetails(employeeRow.dataset.fio || '');
            return;
        }
        if (event.target.closest('[data-salary-download]')) {
            downloadReport();
        }
    });

    // ==================== НАВИГАЦИЯ ====================
    // Desktop navigation
    const desktopSlotsMenu = document.getElementById('desktopSlotsMenuSalary');
    const desktopSlotCourier = document.getElementById('desktopSlotCourierSalary');
    const desktopSlotEngineer = document.getElementById('desktopSlotEngineerSalary');
    const desktopTelegram = document.getElementById('desktopTelegramSalary');
    const desktopNrp = document.getElementById('navNrpDesktop');
    const sidebarTelegram = document.getElementById('sidebarTelegramSalary');

    if (desktopSlotsMenu) {
        desktopSlotsMenu.addEventListener('click', (e) => {
            e.stopPropagation();
            desktopSlotsMenu.classList.toggle('open');
        });
    }

    if (desktopSlotCourier) {
        desktopSlotCourier.addEventListener('click', () => goToSlots('courier'));
    }

    if (desktopSlotEngineer) {
        desktopSlotEngineer.addEventListener('click', () => goToSlots('engineer'));
    }

    if (desktopTelegram) desktopTelegram.addEventListener('click', openTelegram);
    if (desktopNrp) desktopNrp.addEventListener('click', goToNrp);
    if (sidebarTelegram) sidebarTelegram.addEventListener('click', openTelegram);

    // Mobile navigation
    const mobileSlotsMenu = document.getElementById('mobileSlotsMenuSalary');
    const mobileSlotCourier = document.getElementById('mobileSlotCourierSalary');
    const mobileSlotEngineer = document.getElementById('mobileSlotEngineerSalary');
    const mobileTelegram = document.getElementById('mobileTelegramSalary');
    const mobileNrp = document.getElementById('mobileNrpSalary');
    const mobileTasks = document.getElementById('mobileTasksSalary');
    const mobileMenuBtn = document.getElementById('mobileMenuBtnSalary');
    const mobileSidebar = document.getElementById('mobileSidebarSalary');
    const mobileOverlay = document.getElementById('mobileSidebarOverlaySalary');
    const closeSidebar = document.getElementById('closeSidebarSalary');

    if (mobileSlotsMenu) {
        mobileSlotsMenu.addEventListener('click', (e) => {
            e.stopPropagation();
            mobileSlotsMenu.classList.toggle('open');
        });
    }

    if (mobileSlotCourier) {
        mobileSlotCourier.addEventListener('click', () => goToSlots('courier'));
    }

    if (mobileSlotEngineer) {
        mobileSlotEngineer.addEventListener('click', () => goToSlots('engineer'));
    }

    if (mobileTelegram) mobileTelegram.addEventListener('click', openTelegram);
    if (mobileNrp) mobileNrp.addEventListener('click', goToNrp);

    if (mobileMenuBtn) {
        mobileMenuBtn.addEventListener('click', () => {
            if (mobileSidebar) mobileSidebar.classList.add('open');
            if (mobileOverlay) mobileOverlay.classList.add('open');
        });
    }

    if (closeSidebar) {
        closeSidebar.addEventListener('click', () => {
            if (mobileSidebar) mobileSidebar.classList.remove('open');
            if (mobileOverlay) mobileOverlay.classList.remove('open');
        });
    }

    if (mobileOverlay) {
        mobileOverlay.addEventListener('click', () => {
            if (mobileSidebar) mobileSidebar.classList.remove('open');
            if (mobileOverlay) mobileOverlay.classList.remove('open');
        });
    }

    // Закрытие по Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (mobileSidebar) mobileSidebar.classList.remove('open');
            if (mobileOverlay) mobileOverlay.classList.remove('open');
        }
    });

