function go(path){ window.location.href = path; }
document.getElementById('mobileSlotsNrp')?.addEventListener('click',()=>go('/'));
document.getElementById('mobileScheduleNrp')?.addEventListener('click',()=>go('/schedule'));
document.getElementById('mobileSalaryNrp')?.addEventListener('click',()=>go('/salary'));
document.getElementById('mobileTasksNrp')?.addEventListener('click',()=>go('/tasks'));

document.getElementById('mobileMenuBtnNrp')?.addEventListener('click',()=>{
    document.getElementById('mobileSidebarNrp').classList.add('open');
    document.getElementById('mobileSidebarOverlayNrp').classList.add('open');
});
document.getElementById('closeSidebarNrp')?.addEventListener('click',()=>{
    document.getElementById('mobileSidebarNrp').classList.remove('open');
    document.getElementById('mobileSidebarOverlayNrp').classList.remove('open');
});

function setHidden(el, hidden){
    if (!el) return;
    const shouldHide = Boolean(hidden);
    el.classList.toggle('is-hidden', shouldHide);
    if (el.classList.contains('nrp-drawer') || el.classList.contains('nrp-modal-overlay')) {
        el.classList.toggle('open', !shouldHide);
    }
}

let lastNrpModalTrigger = null;
function rememberNrpTrigger(event){
    const target = event?.currentTarget;
    if (target && typeof target.focus === 'function') lastNrpModalTrigger = target;
}
function restoreNrpTriggerFocus(){
    if (lastNrpModalTrigger && typeof lastNrpModalTrigger.focus === 'function') {
        lastNrpModalTrigger.focus();
    }
}

function setUploadTab(tab) {
    const isSingle = tab === 'single';
    document.getElementById('uploadMassPanel')?.classList.toggle('active', !isSingle);
    document.getElementById('uploadSinglePanel')?.classList.toggle('active', isSingle);
    document.getElementById('uploadTabMass')?.classList.toggle('active', !isSingle);
    document.getElementById('uploadTabSingle')?.classList.toggle('active', isSingle);
    const massBtn = document.getElementById('uploadCreateBtn');
    const singleBtn = document.getElementById('addBtnDesktop');
    setHidden(massBtn, isSingle);
    setHidden(singleBtn, !isSingle);
}
function openUploadModal(){
    setUploadTab('mass');
    setHidden(document.getElementById('uploadModalCard'), false);
    setHidden(document.getElementById('uploadOverlay'), false);
}
function closeUploadModal(){
    setHidden(document.getElementById('uploadModalCard'), true);
    setHidden(document.getElementById('uploadOverlay'), true);
    restoreNrpTriggerFocus();
}
document.getElementById('openUploadModalBtn')?.addEventListener('click', (event) => {
    rememberNrpTrigger(event);
    openUploadModal();
});
document.getElementById('openUploadModalBtnMobile')?.addEventListener('click', (event) => {
    rememberNrpTrigger(event);
    openUploadModal();
});
document.getElementById('closeUploadModalBtn')?.addEventListener('click', closeUploadModal);
document.getElementById('uploadOverlay')?.addEventListener('click', closeUploadModal);
