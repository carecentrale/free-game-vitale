// The official age ratings of the Google Play app (SPEC-148). Website pages only, never the game.
// One owner setting (site_settings 'age_ratings', switch 'ratings_on', migration 0077) is the only place a rating is typed:
// /api/site-settings gives it (only while ratings_on is on), www/site-counts.js hands it to show() below, and this file
// fills the footer block, the parents page card and the help answer's table. With the switch off nothing is shown.
// Rules (IARC Advertising and Marketing Guidelines, Live Rating Notice terms): official icon files only, unchanged, from
// /ratings/ on our own site (no outside request), at 68 px (never smaller), each with its region written above it
// (nothing about the visitor is read to choose a rating), descriptors under a solid line in the board's own words.
// The words around them (block title, region labels, link, help words) are in the page itself, so the website's
// translations cover them; rating names and descriptors stay as the board wrote them.
(function (root) {
  'use strict';
  // Regions in the footer's order (part A), then the help-only ones; English words (the page's own words are used if present)
  var REGIONS = [['us_ca', 'US and Canada'], ['europe', 'Europe'], ['germany', 'Germany'], ['australia', 'Australia'],
    ['brazil', 'Brazil'], ['other', 'Other countries'], ['korea', 'South Korea'], ['taiwan', 'Taiwan'],
    ['saudi', 'Saudi Arabia'], ['indonesia', 'Indonesia'], ['russia', 'Russia']];
  var REGION_IDS = REGIONS.map(function (r) { return r[0]; });
  var BOARDS = ['ESRB', 'PEGI', 'USK', 'ACB', 'ClassInd', 'IARC', 'GRAC', 'DGSC', 'GMedia', 'IGRS', 'RARS'];
  var SHOWN = ['on', 'help', 'off'];
  // The official icon files we hold (docs/ASSETS.md; SHA-256 checked by scripts/tests/age-ratings.test.mjs). A rating with
  // no file here shows as words only, never a drawn or borrowed icon.
  var ICONS = {
    'ESRB|EVERYONE 10+ (E10+)': 'esrb-e10.png', 'PEGI|PEGI 7': 'pegi-7.png', 'USK|USK ab 6': 'usk-6.png',
    'ACB|PG (Parental Guidance)': 'acb-pg.png', 'ClassInd|14 anos': 'classind-14.png', 'IARC|7+': 'iarc-7.png',
  };
  var ICON_PX = 68;   // the files are 68 x 68, the website minimum: shown at exactly that size
  // A word from the setting: up to 80 characters, no markup, no control characters (the board's own letters are fine)
  var WORD = /^[^<>"&`\u0000-\u001f\u007f]{0,80}$/;
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  var CERT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var word = function (v) { return typeof v === 'string' && WORD.test(v) ? v.trim() : ''; };

  // Whatever arrives, only checked values leave: null when there is nothing safe to show
  function clean(x) {
    if (!x || typeof x !== 'object' || !Array.isArray(x.rows)) return null;
    var seen = {}, rows = [];
    for (var i = 0; i < x.rows.length && rows.length < 20; i++) {
      var r = x.rows[i] || {};
      if (REGION_IDS.indexOf(r.region) < 0 || seen[r.region] || BOARDS.indexOf(r.board) < 0 || !word(r.rating)) continue;
      seen[r.region] = true;
      rows.push({ region: r.region, board: r.board, rating: word(r.rating), short: word(r.short) || word(r.rating),
        desc: word(r.desc), inter: word(r.inter), shown: SHOWN.indexOf(r.shown) >= 0 ? r.shown : 'off' });
    }
    rows.sort(function (a, b) { return REGION_IDS.indexOf(a.region) - REGION_IDS.indexOf(b.region); });
    if (!rows.length) return null;
    return { cert: CERT.test(x.cert || '') ? x.cert : '', rated: DATE.test(x.rated || '') ? x.rated : '',
      checked: DATE.test(x.checked || '') ? x.checked : '', rows: rows };
  }
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var iconOf = function (r) { var f = ICONS[r.board + '|' + r.rating]; return f ? '/ratings/' + f : ''; };
  var altOf = function (r) { return r.board + ' ' + r.rating; };
  var rowOf = function (R, id) { if (!R) return null; for (var i = 0; i < R.rows.length; i++) if (R.rows[i].region === id) return R.rows[i]; return null; };
  // The page's own words for each region (translated pages carry their own), else English
  function regionWords(words) {
    var out = {};
    for (var i = 0; i < REGIONS.length; i++) out[REGIONS[i][0]] = (words && words[REGIONS[i][0]]) || REGIONS[i][1];
    return out;
  }
  var lines = function (r) { return [r.desc, r.inter].filter(Boolean); };

  // Part A: the footer's icons, in order, each with its region above and its descriptors under a solid line
  function footerItems(R, words) {
    var W = regionWords(words);
    return (R ? R.rows : []).filter(function (r) { return r.shown === 'on'; }).map(function (r) {
      var icon = iconOf(r), d = lines(r);
      return '<li class="ar-item" data-ar-region="' + r.region + '"><span class="ar-region">' + esc(W[r.region]) + '</span>' +
        (icon ? '<img class="ar-icon" src="' + icon + '" alt="' + esc(altOf(r)) + '" width="' + ICON_PX + '" height="' + ICON_PX + '">'
          : '<span class="ar-text" translate="no">' + esc(altOf(r)) + '</span>') +
        (d.length ? '<span class="ar-desc" translate="no">' + d.map(esc).join('<br>') + '</span>' : '') + '</li>';
    }).join('');
  }
  // Part C: the help answer's table of every region that is not off
  function tableHtml(R, words, head) {
    var W = regionWords(words), H = head || ['Where', 'Rating board', 'Rating'];
    var rows = (R ? R.rows : []).filter(function (r) { return r.shown !== 'off'; });
    if (!rows.length) return '';
    return '<table class="ar-table"><thead><tr><th>' + esc(H[0]) + '</th><th>' + esc(H[1]) + '</th><th>' + esc(H[2]) + '</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr data-ar-region="' + r.region + '"><td>' + esc(W[r.region]) + '</td><td translate="no">' + esc(r.board) + '</td><td translate="no">' +
          esc(r.rating) + (lines(r).length ? '<br><small>' + lines(r).map(esc).join(', ') + '</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  // Part B: "Everyone 10+ in the US and Canada, 7 in Europe, 6 in Germany." (from the setting's short words)
  function parentsLine(R, words) {
    var W = regionWords(words), parts = [];
    ['us_ca', 'europe', 'germany'].forEach(function (id) { var r = rowOf(R, id); if (r && r.shown !== 'off') parts.push(r.short + ' in ' + (id === 'us_ca' ? 'the ' : '') + W[id]); });
    return parts.length ? parts.join(', ') + '.' : '';
  }
  // Part B: the card's two icons (ESRB and PEGI, when shown and we hold their files)
  function parentsIcons(R) {
    return ['us_ca', 'europe'].map(function (id) { var r = rowOf(R, id); var icon = r && r.shown === 'on' ? iconOf(r) : '';
      return icon ? '<img class="ar-icon" src="' + icon + '" alt="' + esc(altOf(r)) + '" width="' + ICON_PX + '" height="' + ICON_PX + '">' : ''; }).join('');
  }

  // Fills the page from the setting (null: everything stays hidden, the help answer says "Ratings coming soon")
  function show(raw, doc) {
    doc = doc || root.document;
    if (!doc) return null;
    var R = clean(raw), i;
    var words = {}, w = doc.querySelectorAll('[data-ar-words] [data-r]');
    for (i = 0; i < w.length; i++) words[w[i].getAttribute('data-r')] = (w[i].textContent || '').trim();
    var blocks = doc.querySelectorAll('[data-age-ratings]');
    for (i = 0; i < blocks.length; i++) {
      var list = blocks[i].querySelector('[data-ar-list]'), html = footerItems(R, words);
      if (list) list.innerHTML = html;
      blocks[i].hidden = !html;
    }
    var cards = doc.querySelectorAll('[data-age-card]');
    for (i = 0; i < cards.length; i++) {
      var line = parentsLine(R, words), ic = cards[i].querySelector('[data-ar-icons]'), ln = cards[i].querySelector('[data-ar-line]');
      if (ic) ic.innerHTML = parentsIcons(R);
      if (ln) ln.textContent = line;
      cards[i].hidden = !line;
    }
    var tables = doc.querySelectorAll('[data-age-table]');
    for (i = 0; i < tables.length; i++) {
      var head = (tables[i].getAttribute('data-head') || '').split('|');
      var t = tableHtml(R, words, head.length === 3 ? head : null), box = tables[i].querySelector('[data-ar-rows]'), soon = tables[i].querySelector('[data-ar-soon]');
      if (box) box.innerHTML = t;
      if (soon) soon.hidden = !!t;
    }
    return R;
  }

  var api = { REGIONS: REGIONS, BOARDS: BOARDS, ICONS: ICONS, ICON_PX: ICON_PX, clean: clean, iconOf: iconOf,
    footerItems: footerItems, tableHtml: tableHtml, parentsLine: parentsLine, parentsIcons: parentsIcons, show: show };
  root.dreRatings = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
