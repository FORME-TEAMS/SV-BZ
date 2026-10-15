(function (global) {
  'use strict';
  // Keep bootstrap readable by browsers that cannot parse newer form scripts.
  if (!Object.entries) Object.entries = function (object) {
    return Object.keys(object).map(function (key) { return [key, object[key]]; });
  };
  if (!Object.fromEntries) Object.fromEntries = function (entries) {
    var result = {};
    Array.from(entries).forEach(function (entry) {
      Object.defineProperty(result, entry[0], { value: entry[1], writable: true, enumerable: true, configurable: true });
    });
    return result;
  };
  if (global.Promise && !global.Promise.prototype.finally) global.Promise.prototype.finally = function (callback) {
    var Constructor = this.constructor;
    if (typeof callback !== 'function') return this.then(callback, callback);
    return this.then(function (value) { return Constructor.resolve(callback()).then(function () { return value; }); },
      function (error) { return Constructor.resolve(callback()).then(function () { throw error; }); });
  };
  if (global.Element) {
    if (!global.Element.prototype.append) global.Element.prototype.append = function () {
      for (var i = 0; i < arguments.length; i++) {
        var child = arguments[i];
        this.appendChild(child && child.nodeType ? child : global.document.createTextNode(String(child)));
      }
    };
    if (!global.Element.prototype.replaceChildren) global.Element.prototype.replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      this.append.apply(this, arguments);
    };
  }
  global.addEventListener('error', function (event) {
    var source = event.filename || (event.target && event.target.src) || '';
    if (global.ReportFormStarted || !/\/(?:apiClient|report-form(?:-api|-compat)?)\.js(?:[?#]|$)/.test(source)) return;
    var message = global.document.getElementById('msg');
    if (message) {
      message.textContent = 'Не удалось запустить форму в этом браузере. Обновите страницу. Если ошибка повторяется, обновите браузер или откройте ссылку во внешнем браузере.';
      message.className = 'rf-msg is-error';
    }
  }, true);
})(window);
