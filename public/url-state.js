(function(){
  function read(keys){
    const params = new URLSearchParams(window.location.search);
    const out = {};
    keys.forEach((key)=>{ const v = params.get(key); if (v !== null) out[key]=v; });
    return out;
  }

  function write(values){
    const params = new URLSearchParams(window.location.search);
    Object.entries(values || {}).forEach(([key,value])=>{
      if (value === undefined || value === null || value === '') params.delete(key);
      else params.set(key, String(value));
    });
    const query = params.toString();
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
  }

  window.UrlState = { read, write };
})();
