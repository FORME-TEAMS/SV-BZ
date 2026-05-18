const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const ctx = {
  window: {
    location: { search: '?q=abc&page=2', pathname: '/report-form-admin' },
    history: { replaceState: (_a, _b, u) => { ctx._url = u; } },
    UrlState: {
      read(keys){
        const p = new URLSearchParams(ctx.window.location.search);
        const out = {};
        keys.forEach((k)=>{ const v=p.get(k); if(v!==null) out[k]=v; });
        return out;
      },
      write(values){
        const p = new URLSearchParams(ctx.window.location.search);
        Object.entries(values).forEach(([k,v])=>{ if(v===undefined||v===null||v==='') p.delete(k); else p.set(k,String(v)); });
        const q=p.toString();
        ctx._url = q ? `?${q}` : ctx.window.location.pathname;
      }
    }
  },
  URLSearchParams
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/admin-url-state.js', 'utf8'), ctx);

const state = ctx.window.AdminUrlState.read(['page']);
assert.strictEqual(state.q, 'abc');
assert.strictEqual(state.page, '2');
ctx.window.AdminUrlState.write({ q: 'x', page: '' });
assert.strictEqual(ctx._url, '?q=x');
console.log('adminUrlState.test.js passed');
