// Shows the offline page in the language of the app, which stores the texts (lib/i18n.ts).
// External file because of the CSP.
(function () {
  try {
    var texts = JSON.parse(localStorage.getItem('ashlar-offline'));
    if (!texts) return;
    document.documentElement.lang = texts.lang;
    document.title = texts.title + ' · Ashlar';
    ['title', 'text', 'retry'].forEach(function (id) {
      document.getElementById(id).textContent = texts[id];
    });
  } catch {
    // Storage can be blocked: the page stays in English.
  }
})();
