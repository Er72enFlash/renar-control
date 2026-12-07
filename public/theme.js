// Set theme and language before first paint (no flash). Loaded as a file: the CSP blocks inline scripts.
(function () {
  try {
    var t = localStorage.getItem('rc-theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.documentElement.lang = localStorage.getItem('rc-lang') || 'tr';
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
