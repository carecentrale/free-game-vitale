// SPEC-119 (EPIC-13): the website's language. Loaded only while a language other than English is on (data-langs).
// The picker's choice is kept in this browser (localStorage, never sent, not a cookie). On the first visit to the home page
// only, the browser's own language list chooses French or Spanish; a page whose address names a language is never moved.
// Never an IP address, a location or a location header.
(function () {
  var me = document.currentScript, K = 'site.lang', SEEN = 'site.lang.seen';
  var on = ((me && me.getAttribute('data-langs')) || '').split(' ').filter(Boolean);
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode: nothing kept */ } }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[data-lang]') : null;
    if (a) set(K, a.getAttribute('data-lang'));
  });
  var first = !get(SEEN);
  set(SEEN, '1');
  if (location.pathname !== '/') return;
  var pick = get(K);
  if (!pick && first) {
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
    for (var i = 0; i < list.length; i++) {
      var l = String(list[i] || '').toLowerCase().split('-')[0];
      if (l === 'en' || on.indexOf(l) >= 0) { pick = l; break; }
    }
  }
  if (pick && pick !== 'en' && on.indexOf(pick) >= 0) location.replace('/' + pick + '/');
})();
