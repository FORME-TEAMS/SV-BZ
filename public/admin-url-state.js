(function(){
  const DEFAULT_KEYS = ['q','cat','cityFilter','status','from','to','sortBy','sortOrder','pageSize','statsPeriod','statsSort','deletedMode'];

  function read(extraKeys){
    const keys = [...DEFAULT_KEYS, ...(extraKeys || [])];
    return window.UrlState?.read(keys) || {};
  }

  function write(values){
    if (window.UrlState?.write) return window.UrlState.write(values || {});
    const params = new URLSearchParams(window.location.search);
    Object.entries(values || {}).forEach(([key, value])=>{
      if (value === undefined || value === null || value === '') params.delete(key);
      else params.set(key, String(value));
    });
    const query = params.toString();
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
  }

  window.AdminUrlState = { DEFAULT_KEYS, read, write };
})();
