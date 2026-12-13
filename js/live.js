/* Tiny "live update" helper: window.aagLive(fn) calls fn() every few seconds while the page is
   visible, and straight away when the visitor comes back to the tab, so changes made in the admin
   (or new reviews) appear without refreshing. Each fn decides itself whether anything changed. */
(function () {
  'use strict';
  var INTERVAL = 6000, jobs = [], timer = null;
  function tick() { if (!document.hidden) jobs.forEach(function (f) { try { f(); } catch (e) {} }); }
  function start() { if (!timer) timer = setInterval(tick, INTERVAL); }
  window.aagLive = function (fn) { jobs.push(fn); start(); };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  window.addEventListener('focus', tick);
  window.addEventListener('online', tick);
})();
