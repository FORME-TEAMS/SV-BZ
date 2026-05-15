(function initAppStorage(global){
  const VERSION = 'v1';
  const PREFIX = 'money-app';

  function key(raw) { return `${PREFIX}:${VERSION}:${raw}`; }

  function set(raw, value) {
    try { localStorage.setItem(key(raw), JSON.stringify(value)); return true; } catch (_) { return false; }
  }

  function get(raw, fallback = null) {
    try {
      const rawValue = localStorage.getItem(key(raw));
      if (rawValue == null) return fallback;
      return JSON.parse(rawValue);
    } catch (_) { return fallback; }
  }

  function remove(raw) {
    try { localStorage.removeItem(key(raw)); return true; } catch (_) { return false; }
  }

  global.AppStorage = { set, get, remove, key };
})(window);
