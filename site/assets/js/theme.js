/* 主题切换：与基准站一致的结构，存储 key 改为 smallpdf-theme */
(function () {
  var KEY = 'smallpdf-theme';
  function apply(t) {
    document.documentElement.setAttribute('data-theme', t);
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    metas.forEach(function (meta) {
      var media = meta.getAttribute('media') || '';
      if (media.indexOf('dark') !== -1) meta.setAttribute('content', '#0e0e12');
      else meta.setAttribute('content', '#ffffff');
    });
  }
  var stored = null;
  try { stored = localStorage.getItem(KEY); } catch (e) {}
  if (stored !== 'dark' && stored !== 'light') {
    stored = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  apply(stored);
  window.toggleTheme = function () {
    var cur = document.documentElement.getAttribute('data-theme');
    var next = cur === 'dark' ? 'light' : 'dark';
    apply(next);
    try { localStorage.setItem(KEY, next); } catch (e) {}
  };
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.addEventListener('click', window.toggleTheme);
    });
  });
})();
