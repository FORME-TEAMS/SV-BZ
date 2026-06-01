(function(){
  function normalizeSearchText(value){
    return String(value || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchesAnyField(query, fields){
    const normalizedQuery = normalizeSearchText(query);
    if (!normalizedQuery) return true;
    return (fields || []).some((field)=>normalizeSearchText(field).includes(normalizedQuery));
  }

  function splitSearchTokens(query){
    return normalizeSearchText(query).split(' ').filter(Boolean);
  }

  window.SharedSearch = { normalizeSearchText, matchesAnyField, splitSearchTokens };
})();
