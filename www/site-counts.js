// Website visit counts and the Google Play badge (SPEC-102 parts B, E and H). Website pages only: scripts/site-pages.mjs
// adds this file to the pages that may be counted (home, help, What is new, teachers, contact, terms, providers, privacy and
// the signed-out parents page). Never in /play/, never in the Android app, never on unsubscribe, delete-my-data or 404.
//
// What it does, in order:
// 1. Nothing at all unless the page is on dreneric.com itself and not inside the Android app (the app shows these files
//    from its own address and adds window.Capacitor before any page script). Previews and local copies do nothing.
// 2. Reads the owner's "Website and search" switches from /api/site-settings (Vercel keeps one answer 5 minutes).
// 3. play_listing_live: shows the "Get it on Google Play" badges already in the page.
// 4. site_counts_on, and the browser sends neither Global Privacy Control nor Do Not Track: loads Vercel Web Analytics.
//    Page views only; the address is sent without anything after "?" or "#". No cookie, nothing stored by the counter.
// 5. Google Analytics 4 only when the owner switched it on and filled an ID: a bar asks the grown-up first. Nothing goes to
//    Google and no Google cookie is set before "Yes". Global Privacy Control or Do Not Track counts as "No thanks".
// The signed-in parent portal is never counted: parents.mjs calls window.dreSite.stop() on sign-in, and a page opened
// while signed in does not load the counter at all.
(function () {
  'use strict';
  var me = document.currentScript;
  var countHere = !!(me && me.dataset.count === '1');
  var stopped = false;
  var api = window.dreSite = { stop: function () { stopped = true; }, stopped: function () { return stopped; }, settings: null };
  var test = window.dreSiteTest || null;   // browser tests only: pretend to be dreneric.com
  var host = test ? 'dreneric.com' : location.hostname;
  if (host !== 'dreneric.com' || window.Capacitor) return;

  var nav = navigator;
  var optedOut = nav.globalPrivacyControl === true || nav.doNotTrack === '1' || nav.doNotTrack === 'yes' || window.doNotTrack === '1';
  api.optedOut = optedOut;
  var bare = function (u) { try { var x = new URL(u, location.href); return x.origin + x.pathname; } catch (e) { return location.origin + location.pathname; } };
  var signedIn = function () {
    try { for (var i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) return true; } catch (e) {}
    return false;
  };
  var PLAY_URL = 'https://play.google.com/store/apps/details?id=com.drenerics.adventurers&referrer=utm_source%3Ddreneric_site';

  function badges(on) {
    var list = document.querySelectorAll('[data-play-badge]');
    for (var i = 0; i < list.length; i++) { list[i].hidden = !on; var a = list[i].querySelector('a'); if (a) a.href = PLAY_URL; }
  }

  function vercelCounts() {
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    window.va('beforeSend', function (ev) {
      if (stopped) return null;
      ev.url = bare(ev.url);
      return ev;
    });
    var s = document.createElement('script');
    s.defer = true; s.src = '/_vercel/insights/script.js'; s.dataset.siteCounter = 'vercel';
    document.head.appendChild(s);
  }

  // ---- Google Analytics 4, only after a grown-up's yes (part H) ----
  var CHOICE_KEY = 'dre.siteStats', YEAR = 365 * 24 * 3600 * 1000;
  var BAR = { ask: 'May we count your visit with Google Analytics? It sets cookies. We never use it for ads.', yes: 'Yes, that\'s fine', no: 'No thanks' };
  api.barText = BAR;
  function choice() {
    if (optedOut) return 'no';
    try { var c = JSON.parse(localStorage.getItem(CHOICE_KEY) || 'null'); if (c && (c.a === 'yes' || c.a === 'no') && Date.now() - c.t < YEAR) return c.a; } catch (e) {}
    return null;
  }
  function keep(a) { try { localStorage.setItem(CHOICE_KEY, JSON.stringify({ a: a, t: Date.now() })); } catch (e) {} }
  var gaLoaded = false;
  function gaStart(id) {
    if (gaLoaded || stopped) return; gaLoaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    window.gtag('set', 'ads_data_redaction', true);
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    window.gtag('js', new Date());
    window.gtag('config', id, { page_location: bare(location.href), page_referrer: document.referrer ? bare(document.referrer) : '',
      allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id); s.dataset.siteCounter = 'google';
    document.head.appendChild(s);
  }
  function bar(id) {
    var old = document.getElementById('statsBar'); if (old) old.remove();
    var b = document.createElement('div');
    b.id = 'statsBar'; b.className = 'stats-bar'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Website statistics');
    var p = document.createElement('p'); p.textContent = BAR.ask; b.appendChild(p);
    var row = document.createElement('div'); row.className = 'row';
    [['yes', BAR.yes], ['no', BAR.no]].forEach(function (x) {
      var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn btn-line'; btn.dataset.stats = x[0]; btn.textContent = x[1];
      btn.addEventListener('click', function () {
        keep(x[0]); b.remove();
        if (x[0] === 'yes') gaStart(id);
        else if (gaLoaded && window.gtag) window.gtag('consent', 'update', { analytics_storage: 'denied' });
      });
      row.appendChild(btn);
    });
    b.appendChild(row);
    document.body.appendChild(b);
  }
  function googleAnalytics(id) {
    var links = document.querySelectorAll('[data-site-stats]');
    for (var i = 0; i < links.length; i++) {
      links[i].hidden = false;
      links[i].addEventListener('click', function (e) { e.preventDefault(); if (!optedOut) bar(id); });
    }
    var c = choice();
    if (c === 'yes') gaStart(id);
    else if (c === null) bar(id);
  }

  function start(s) {
    api.settings = s;
    badges(!!s.play);
    // the privacy and providers pages show the Google Analytics words only while it is switched on (part H)
    var ga = document.querySelectorAll('[data-when-ga]'), noGa = document.querySelectorAll('[data-when-no-ga]');
    for (var i = 0; i < ga.length; i++) ga[i].hidden = !s.ga;
    for (var j = 0; j < noGa.length; j++) noGa[j].hidden = !!s.ga;
    if (!countHere || stopped || signedIn()) return;
    if (s.counts && !optedOut) vercelCounts();
    if (s.ga) googleAnalytics(s.ga);
  }
  var go = function () {
    if (test && test.settings) return start(test.settings);
    fetch('/api/site-settings').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) { if (s && typeof s === 'object') start(s); }).catch(function () {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
