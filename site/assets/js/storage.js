/* 本地存储封装：前缀 smallpdf-，所有读写静默降级 */
(function () {
  var PREFIX = 'smallpdf-';
  var memory = {};

  function rawGet(key) {
    try { return localStorage.getItem(PREFIX + key); } catch (e) { return null; }
  }
  function rawSet(key, value) {
    memory[key] = value;
    try { localStorage.setItem(PREFIX + key, value); } catch (e) {}
  }
  function get(key, fallback) {
    var raw = rawGet(key);
    if (raw === null) {
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : fallback;
    }
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }
  function set(key, value) { rawSet(key, JSON.stringify(value)); }
  function remove(key) {
    delete memory[key];
    try { localStorage.removeItem(PREFIX + key); } catch (e) {}
  }

  function today() {
    try { return new Date().toISOString().slice(0, 10); } catch (e) { return ''; }
  }
  function usage() {
    var u = get('usage', null);
    if (!u || typeof u !== 'object' || u.date !== today()) return { date: today(), count: 0 };
    return { date: u.date, count: Math.max(0, Number(u.count) || 0) };
  }
  function consume() {
    var u = usage();
    u.count = Math.min(99, u.count + 1);
    set('usage', u);
    return u;
  }
  function remaining() { return Math.max(0, 2 - usage().count); }

  function history() {
    var h = get('history', []);
    return Array.isArray(h) ? h.slice(0, 20) : [];
  }
  function addHistory(entry) {
    var h = history();
    h.unshift(entry);
    set('history', h.slice(0, 20));
  }

  function pro() { return get('pro-demo', 'inactive') === 'active'; }
  function setPro(on) { set('pro-demo', on ? 'active' : 'inactive'); }

  window.SmallStore = {
    get: get, set: set, remove: remove,
    usage: usage, consume: consume, remaining: remaining,
    history: history, addHistory: addHistory,
    pro: pro, setPro: setPro
  };

  window.SmallToast = (function () {
    var el;
    return function (msg) {
      if (!el) { el = document.querySelector('.toast'); }
      if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(el._t);
      el._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
    };
  })();

  window.copyText = function (text, label) {
    function done() { window.SmallToast((label || 'Copied') + ': ' + text); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) {}
      document.body.removeChild(ta);
    }
  };
})();
