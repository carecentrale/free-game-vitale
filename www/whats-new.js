// What is new (SPEC-161): By date or By theme, New/Better/Fixed, and a search that filters as you type. All in this page:
// what is typed is never sent, kept, counted or put in the address. The notes are in the page; this shows, hides and marks them.
(function () {
  var d = document, $ = function (s, r) { return (r || d).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || d).querySelectorAll(s)); };
  var bar = $('#wnBar'), dateBox = $('#wnDate'), themeBox = $('#wnTheme'), q = $('#wnQ'), x = $('#wnX'), none = $('#wnNone');
  if (!bar || !dateBox || !themeBox) return;
  var PER = 10, word = function (k) { var e = $('#wnWords [data-w="' + k + '"]'); return e ? e.textContent : k; };
  var lang = (d.documentElement.lang || 'en').slice(0, 2), fmt;
  try { fmt = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); } catch (e) {}
  var kindWord = {}, themes = {};
  $$('[data-k]', bar).forEach(function (b) { kindWord[b.getAttribute('data-k')] = b.textContent; });
  $$('details[data-th]', themeBox).forEach(function (g) { themes[g.getAttribute('data-key')] = { name: $('h2', g).textContent, u: g.getAttribute('data-u'), g: g }; });
  var KIND = { n: 'new', b: 'better', f: 'fixed' };
  // the date in words, the kind in the page's language, and the theme links (each opens that theme's page)
  $$('section[data-t]', dateBox).forEach(function (s) {
    var t = $('time', s), b = $('b[class^="k-"]', s);
    if (t) { var iso = t.textContent; t.setAttribute('datetime', iso); if (fmt) try { t.textContent = fmt.format(new Date(iso + 'T00:00:00Z')); } catch (e) {} }
    if (b) { var k = KIND[b.className.slice(2)]; s.setAttribute('data-k', k); if (kindWord[k]) b.textContent = kindWord[k]; }
    s.getAttribute('data-t').split('').forEach(function (c) {
      var th = themes[c]; if (!th || !b) return;
      var a = d.createElement('a'); a.href = th.u; a.textContent = th.name; b.parentNode.appendChild(d.createTextNode(' ')); b.parentNode.appendChild(a);
    });
  });
  var groupsOf = function (box) { return $$('details.wn-g', box); };
  var entriesOf = function (g) { return $$('section[data-t]', g); };
  // By theme: a copy of each note in each of its themes (no id: old links find the note in By date)
  var themesMade = false;
  function makeThemes() {
    if (themesMade) return; themesMade = true;
    $$('section[data-t]', dateBox).forEach(function (s) {
      s.getAttribute('data-t').split('').forEach(function (c) {
        var th = themes[c]; if (!th) return;
        var copy = s.cloneNode(true); copy.removeAttribute('id'); copy.setAttribute('data-of', s.id);
        th.g.insertBefore(copy, $('.wn-tp', th.g));
      });
    });
    hint(themeBox);
  }
  // Open or Fold at the end of each group's line
  function hint(box) {
    groupsOf(box).forEach(function (g) {
      var sm = $('summary', g), h = $('.wn-of', sm);
      if (!h) { h = d.createElement('span'); h.className = 'wn-of'; sm.appendChild(h); g.addEventListener('toggle', function () { h.textContent = g.open ? word('fold') : word('open'); if (g.open && !words.length) limit(g); }); }
      h.textContent = g.open ? word('fold') : word('open');
    });
  }
  hint(dateBox);
  var kind = '', words = [], view = 'date', orig = new WeakMap();
  var box = function () { return view === 'date' ? dateBox : themeBox; };
  var matches = function (s) {
    if (kind && s.getAttribute('data-k') !== kind) return false;
    if (!words.length) return true;
    var t = s.textContent.toLowerCase();
    return words.every(function (w) { return t.indexOf(w) >= 0; });
  };
  // 10 at a time in an open group; "Show 10 more" shows the next ten
  function limit(g, upTo) {
    var shown = entriesOf(g).filter(function (s) { return !s.classList.contains('wn-no'); });
    var n = Math.max(Number(g.getAttribute('data-n') || PER), upTo || 0);
    g.setAttribute('data-n', n);
    if (words.length) n = shown.length;
    shown.forEach(function (s, i) { s.hidden = i >= n; });
    var more = $('.wn-more', g);
    if (!more) {
      more = d.createElement('button'); more.type = 'button'; more.className = 'btn btn-line wn-more'; more.textContent = word('more');
      more.addEventListener('click', function () { var first = entriesOf(g).filter(function (s) { return s.hidden && !s.classList.contains('wn-no'); })[0]; g.setAttribute('data-n', n + PER); limit(g); if (first) { var f = $('h3', first); f.tabIndex = -1; f.focus(); } });
      g.insertBefore(more, $('.wn-tp', g));
    }
    more.hidden = shown.length <= n;
  }
  // the words found, marked in the titles and lines
  function mark(s) {
    $$('h3, li', s).forEach(function (el) {
      if (!orig.has(el)) orig.set(el, el.innerHTML); else el.innerHTML = orig.get(el);
      if (!words.length) return;
      var walk = d.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [], n;
      while ((n = walk.nextNode())) nodes.push(n);
      nodes.forEach(function (node) {
        var text = node.nodeValue, low = text.toLowerCase(), parts = [], at = 0;
        for (;;) {
          var best = -1, len = 0;
          words.forEach(function (w) { var i = low.indexOf(w, at); if (i >= 0 && (best < 0 || i < best)) { best = i; len = w.length; } });
          if (best < 0) break;
          parts.push(text.slice(at, best), [text.slice(best, best + len)]); at = best + len;
        }
        if (!parts.length) return;
        parts.push(text.slice(at));
        var f = d.createDocumentFragment();
        parts.forEach(function (p) { if (typeof p === 'string') f.appendChild(d.createTextNode(p)); else { var m = d.createElement('mark'); m.textContent = p[0]; f.appendChild(m); } });
        node.parentNode.replaceChild(f, node);
      });
    });
  }
  var openBefore = null;
  function apply() {
    var b = box(), found = 0;
    if (words.length && !openBefore) openBefore = groupsOf(b).map(function (g) { return g.open; });
    groupsOf(b).forEach(function (g, i) {
      var n = 0;
      entriesOf(g).forEach(function (s) { var ok = matches(s); s.classList.toggle('wn-no', !ok); if (ok) n++; mark(s); });
      found += n;
      g.hidden = !n && !!(kind || words.length);
      if (words.length) g.open = n > 0;
      else if (openBefore) g.open = openBefore[i];
      limit(g);
    });
    if (!words.length) openBefore = null;
    none.hidden = found > 0;
    x.hidden = !q.value;
  }
  bar.hidden = false;
  $$('[data-view]', bar).forEach(function (b) {
    b.addEventListener('click', function () {
      view = b.getAttribute('data-view');
      if (view === 'theme') makeThemes();
      $$('[data-view]', bar).forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      dateBox.hidden = view !== 'date'; themeBox.hidden = view !== 'theme';
      openBefore = null; apply();
    });
  });
  $$('[data-k]', bar).forEach(function (b) {
    b.addEventListener('click', function () {
      kind = b.getAttribute('data-k');
      $$('[data-k]', bar).forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      apply();
    });
  });
  q.addEventListener('input', function () {
    words = q.value.toLowerCase().split(/\s+/).filter(function (w) { return w.length > 1; });
    apply();
  });
  x.addEventListener('click', function () { q.value = ''; words = []; apply(); q.focus(); });
  // An old link (#v0.6.123): By date, its group open, the note shown, scrolled to and marked for a few seconds
  function toHash() {
    var m = /^#v\d+\.\d+\.\d+$/.test(location.hash) && d.getElementById(location.hash.slice(1));
    if (!m || !dateBox.contains(m)) return;
    if (view !== 'date') $('[data-view="date"]', bar).click();
    if (words.length || kind) { q.value = ''; words = []; kind = ''; $('[data-k=""]', bar).click(); }
    var g = m.closest('details.wn-g');
    g.open = true; limit(g, entriesOf(g).indexOf(m) + 1);
    m.classList.add('wn-mark'); m.scrollIntoView(); requestAnimationFrame(function () { m.scrollIntoView(); });
    setTimeout(function () { m.classList.remove('wn-mark'); }, 4000);
  }
  apply();
  window.addEventListener('hashchange', toHash);
  toHash();
})();
