(function initScheduleUtils(global){
  function todayIso(){ const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
  function addDaysIso(iso, days){ const [y,m,d]=iso.split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); date.setUTCDate(date.getUTCDate()+days); return date.toISOString().slice(0,10); }
  function mondayOf(iso){ const [y,m,d]=iso.split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); const day=date.getUTCDay() || 7; date.setUTCDate(date.getUTCDate()-day+1); return date.toISOString().slice(0,10); }
  function daysUntilWeekEnd(iso){ const [y,m,d]=iso.split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); const day=date.getUTCDay() || 7; return 8 - day; }
  function formatDay(iso){ const [y,m,d]=iso.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)).toLocaleDateString('ru-RU',{day:'2-digit',month:'short'}).replace('.',''); }
  function dayName(iso){ const [y,m,d]=iso.split('-').map(Number); return new Date(Date.UTC(y,m-1,d)).toLocaleDateString('ru-RU',{weekday:'short'}).replace('.',''); }
  function escapeHtml(value){return String(value ?? '').replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));}
  function roleLabel(role){ return role === 'engineer' ? 'Муверы/инженеры' : 'Курьеры'; }
  function getSlotVisualState(rawStatus){
    const normalized = String(rawStatus || '').trim().toLowerCase();
    if(!normalized) return { cardClass: 'slot-planned', badgeClass: 'slot-status-planned', label: 'Запланирован' };
    if(normalized.includes('отмен')) return { cardClass: 'slot-cancelled', badgeClass: 'slot-status-cancelled', label: 'Отменен' };
    if(normalized.includes('провал') || normalized.includes('невыход') || normalized.includes('не выш') || normalized.includes('no show')) return { cardClass: 'slot-failed', badgeClass: 'slot-status-failed', label: 'Невыход' };
    if(normalized.includes('процес')) return { cardClass: 'slot-in-progress', badgeClass: 'slot-status-in-progress', label: 'В процессе' };
    if(normalized.includes('заплан')) return { cardClass: 'slot-planned', badgeClass: 'slot-status-planned', label: 'Запланирован' };
    return { cardClass: 'slot-in-progress', badgeClass: 'slot-status-in-progress', label: rawStatus };
  }

  global.ScheduleUtils = { todayIso, addDaysIso, mondayOf, daysUntilWeekEnd, formatDay, dayName, escapeHtml, roleLabel, getSlotVisualState };
})(window);
