// Website visit counts and the Google Play badge (SPEC-102 parts B, E and H). Website pages only: scripts/site-pages.mjs
// adds this file to the pages that may be counted (home, help, What is new, teachers, contact, terms, providers, privacy and
// the signed-out parents page). Never in /play/, never in the Android app, never on unsubscribe, delete-my-data or 404.
//
// What it does, in order:
// 1. Nothing at all unless the page is on dreneric.com itself and not inside the Android app (the app shows these files
//    from its own address and adds window.Capacitor before any page script). Previews and local copies do nothing.
// 2. Reads the owner's "Website and search" switches from /api/site-settings (Vercel keeps one answer 5 minutes).
// 3. play_listing_live: shows the "Get it on Google Play" badges already in the page. SPEC-148: ratings_on hands the
//    owner's age ratings to www/age-ratings.js (footer, parents card, help table); nothing about the visitor is read.
// 4. site_counts_on with a PostHog key (SPEC-149), and the browser sends neither Global Privacy Control nor Do Not Track:
//    loads PostHog (EU), cookieless "always". Page views, page leaves and four named website events only; the address is
//    sent without anything after "?" or "#". No cookie, nothing stored by the counter. (Vercel Web Analytics is gone.)
// 5. Google Analytics 4 only when the owner switched it on and filled an ID: a bar asks the grown-up first. Nothing goes to
//    Google and no Google cookie is set before "Yes". Global Privacy Control or Do Not Track counts as "No thanks".
// The signed-in parent portal (SPEC-149): parents.mjs calls window.dreSite.portal(part) and only the fixed part name
// (/parents#home, #limits, #activity, #learning, #account, #support) is sent; any other part sends nothing. Google
// Analytics never runs while a grown-up is signed in.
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

  // ---- PostHog (SPEC-149 part A, in place of Vercel Web Analytics) ----
  // Cookieless "always": nothing is stored in the browser. No autocapture, no recordings, no surveys, no person profiles,
  // no identify(), ever. Every address leaves without "?" or "#"; in the signed-in parent portal only a fixed part name
  // (PORTAL_PARTS) is sent, never anything on the screen. Only the four named website events, with no properties.
  var PH_HOSTS = { eu: 'https://eu.i.posthog.com', us: 'https://us.i.posthog.com' };
  var PH_ASSETS = { eu: 'https://eu-assets.i.posthog.com', us: 'https://us-assets.i.posthog.com' };
  var PH_EVENTS = ['play_now_clicked', 'get_app_clicked', 'parents_signin_started', 'help_search_used'];
  var PORTAL_PARTS = ['home', 'limits', 'activity', 'learning', 'account', 'support'];
  var PH_KEY = /^phc_[A-Za-z0-9_-]{20,80}$/;
  var ph = null, phQueue = [], portalPart = null;
  api.events = PH_EVENTS; api.portalParts = PORTAL_PARTS;
  // The page address as PostHog may see it: bare, or the fixed part name while a grown-up is signed in
  function shownUrl() { return portalPart ? location.origin + '/parents#' + portalPart : bare(location.href); }
  var PH_KEEP = ['$current_url', '$host', '$pathname', '$referrer', '$referring_domain', '$browser', '$browser_version', '$os',
    '$device_type', '$screen_height', '$screen_width', '$viewport_height', '$viewport_width', '$lib', '$lib_version',
    '$insert_id', '$time', 'distinct_id', '$session_id', '$window_id', '$pageview_id', '$prev_pageview_pathname', 'token',
    '$is_identified', '$process_person_profile', '$cookieless_mode', '$raw_user_agent', '$pageleave_scroll_pct'];
  // Every event passes here last: only known events, only harmless properties, and the cleaned address
  function phClean(ev) {
    if (!ev || stopped) return null;
    var name = ev.event;
    if (name !== '$pageview' && name !== '$pageleave' && PH_EVENTS.indexOf(name) < 0) return null;
    var p = ev.properties || {}, out = {};
    for (var i = 0; i < PH_KEEP.length; i++) if (p[PH_KEEP[i]] !== undefined) out[PH_KEEP[i]] = p[PH_KEEP[i]];
    var u = shownUrl();
    out.$current_url = u;
    try { out.$pathname = new URL(u).pathname + (portalPart ? '#' + portalPart : ''); } catch (e) { out.$pathname = '/'; }
    if (out.$prev_pageview_pathname) out.$prev_pageview_pathname = String(out.$prev_pageview_pathname).split(/[?#]/)[0];
    if (portalPart) { out.$referrer = '$direct'; out.$referring_domain = '$direct'; }
    else if (typeof out.$referrer === 'string' && out.$referrer !== '$direct') out.$referrer = bare(out.$referrer);
    ev.properties = out;
    delete ev.$set; delete ev.$set_once;
    return ev;
  }
  function phStart(cfg) {
    if (ph || stopped || !cfg || !PH_KEY.test(cfg.key || '')) return;
    var region = cfg.region === 'us' ? 'us' : 'eu';
    ph = { loading: true };
    var s = document.createElement('script');
    s.async = true; s.src = PH_ASSETS[region] + '/static/array.js'; s.dataset.siteCounter = 'posthog'; s.crossOrigin = 'anonymous';
    s.onload = function () {
      var P = window.posthog;
      if (!P || typeof P.init !== 'function' || stopped) return;
      P.init(cfg.key, {
        api_host: PH_HOSTS[region], cookieless_mode: 'always', persistence: 'memory', person_profiles: 'never',
        autocapture: false, capture_pageview: false, capture_pageleave: true, disable_session_recording: true,
        disable_surveys: true, enable_heatmaps: false, capture_dead_clicks: false, capture_exceptions: false,
        mask_all_text: true, mask_all_element_attributes: true, disable_external_dependency_loading: true,
        advanced_disable_feature_flags: true, before_send: phClean,
      });
      ph = P;
      P.capture('$pageview');
      while (phQueue.length) P.capture(phQueue.shift());
    };
    document.head.appendChild(s);
  }
  function phEvent(name) {
    if (stopped || PH_EVENTS.indexOf(name) < 0) return;
    if (ph && typeof ph.capture === 'function') ph.capture(name); else if (ph) phQueue.push(name);
  }
  api.event = phEvent;
  // The signed-in parent portal (parents.mjs): one page view of a fixed part name, nothing else from the screen
  api.portal = function (part) {
    portalPart = PORTAL_PARTS.indexOf(part) >= 0 ? part : null;
    if (portalPart && ph && typeof ph.capture === 'function') ph.capture('$pageview');
    return portalPart;
  };
  api.signedOut = function () { portalPart = null; };
  // Clicks the website counts: Play now (any link to /play/), Get the app (the Google Play badge), parents' sign-in started,
  // help search used (only that it was used: the words are never read)
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a,button') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (/^(https:\/\/dreneric\.com)?\/play\/?$/.test(href)) phEvent('play_now_clicked');
    else if (a.closest('[data-play-badge]')) phEvent('get_app_clicked');
    else if (a.id === 'googleIn' || a.id === 'sendCode') phEvent('parents_signin_started');
  }, true);
  var helpUsed = false;
  document.addEventListener('input', function (e) {
    if (!helpUsed && e.target && e.target.id === 'helpQ') { helpUsed = true; phEvent('help_search_used'); }
  }, true);
  api.phClean = phClean;   // tests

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
    // SPEC-148: the official age ratings (www/age-ratings.js), only while the owner's ratings_on is on; null hides them
    if (window.dreRatings) try { window.dreRatings.show(s.ratings || null); } catch (e) {}
    // the privacy and providers pages show the Google Analytics words only while it is switched on (part H)
    var ga = document.querySelectorAll('[data-when-ga]'), noGa = document.querySelectorAll('[data-when-no-ga]');
    for (var i = 0; i < ga.length; i++) ga[i].hidden = !s.ga;
    for (var j = 0; j < noGa.length; j++) noGa[j].hidden = !!s.ga;
    if (!countHere || stopped) return;
    // SPEC-149: counting goes on in the signed-in portal (fixed part names only); Google Analytics never runs there
    if (s.counts && s.ph && !optedOut) phStart(s.ph);
    if (s.ga && !signedIn()) googleAnalytics(s.ga);
  }
  var go = function () {
    if (test && test.settings) return start(test.settings);
    fetch('/api/site-settings').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) { if (s && typeof s === 'object') start(s); }).catch(function () {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
