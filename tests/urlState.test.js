const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

function loadWithSearch(search) {
  const context = {
    window: {
      location: { search, pathname: '/consumables.html' },
      history: {
        replaceState(_a, _b, url) {
          context._lastUrl = url;
        }
      }
    },
    URLSearchParams
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('public/url-state.js', 'utf8'), context);
  return context;
}

(() => {
  const ctx = loadWithSearch('?q=test&page=2');
  const state = ctx.window.UrlState.read(['q', 'page', 'none']);
  assert.strictEqual(JSON.stringify(state), JSON.stringify({ q: 'test', page: '2' }));
})();

(() => {
  const ctx = loadWithSearch('?q=old&page=3');
  ctx.window.UrlState.write({ q: 'new', page: '', mode: 'all' });
  assert.strictEqual(ctx._lastUrl, '?q=new&mode=all');
})();

console.log('urlState.test.js passed');
