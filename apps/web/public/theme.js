// Runs before first paint to avoid a flash of the wrong theme. External file because of the CSP.
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem('ashlar-theme');
  } catch {
    // Storage can be blocked: follow the system theme.
  }
  var dark =
    saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#1C1A17' : '#F6F3EE';
})();
