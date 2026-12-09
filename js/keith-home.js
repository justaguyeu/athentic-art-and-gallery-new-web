// Home page: show Keith's portrait from the database (the one he uploads in his admin Profile tab).
// Falls back silently to the bundled images/keith-joachim.jpg if Supabase isn't set up or has no photo.
(function () {
  'use strict';
  var cfg = window.KEITH_SUPABASE || {};
  var img = document.getElementById('keithHomePhoto');
  if (!img || !cfg.url || !cfg.anonKey || /YOUR-/.test(cfg.url + cfg.anonKey)) return;
  var base = cfg.url.replace(/\/+$/, '');
  fetch(base + '/rest/v1/keith_profile?select=photo_path&id=eq.1', {
    headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }
  }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
    var path = rows && rows[0] && rows[0].photo_path;
    if (!path) return;
    img.src = base + '/storage/v1/object/public/' + (cfg.bucket || 'keith-projects') + '/' +
      String(path).split('/').map(encodeURIComponent).join('/');
  }).catch(function () { /* keep the bundled photo */ });
})();
