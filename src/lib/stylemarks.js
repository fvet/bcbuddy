// Style markers: colours that an AL app sends as text
//
// An AL page can only use the seven styles BC ships. A companion column
// (captioned `<Field>$CellStyle` or `$RowStyle`, locked so no translation
// changes the caption) carries a marker as its text instead, e.g.
// `~fg=#A4262C;bg=#FFF4CE;st=B;pre=⚠~`. This module reads that text, applies
// it to the grid and hides the companion columns. It is off by default and
// undocumented on purpose (beta); see the switch in the options page.
//
// Grammar (anything else gets no styling):
//   ~key=value;key=value~
//   fg, bg   a colour: #RRGGBB, or a CSS colour name from CSS_NAMES
//   st       any of B (bold), I (italic), U (underline), S (strikethrough)
//   pre, suf one emoji (a single pictographic symbol, at most 4 characters)
// A marker is only styling. Nothing from it becomes HTML or CSS text: colours
// go through setProperty, emoji through a data attribute read by ::before and
// ::after, which takes text only.
//
// Rules (match the tests in tests/test-stylemarks.html):
//   - A marker sets only the properties it names; the rest is BC's own style.
//   - A selected row (aria-selected="true") keeps BC's selection colour: its
//     markers step aside, the text colour and flags stay.
//   - Text that falls below WCAG AA contrast (4.5:1) on its background becomes
//     black or white, whichever reads better.
//   - A caption that appears twice in one grid is not matched (fail closed):
//     no colour from either column, and the columns are still hidden.
//   - No marker columns on the grid: nothing happens at all.
//
// Cost: the header is read once per grid render and the rows once per change
// to the body (childList on the tbody, and clicks or key presses inside it).
// There is no subtree observer and no listener on the document. Only tables
// that carry a marker caption are touched.

(function () {
  'use strict';

  var BCBuddy = (window.BCBuddy = window.BCBuddy || {});

  var CSS_NAMES = ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan ' +
    'darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen ' +
    'darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey ' +
    'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite ' +
    'forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray grey green greenyellow honeydew hotpink ' +
    'indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral ' +
    'lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
    'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta ' +
    'maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue ' +
    'mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
    'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
    'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red ' +
    'rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue ' +
    'slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white ' +
    'whitesmoke yellow yellowgreen').split(' ');
  var NAME_SET = {};
  CSS_NAMES.forEach(function (n) { NAME_SET[n] = true; });

  var FLAGS = { B: 'bold', I: 'italic', U: 'underline', S: 'line-through' };
  var HEX = /^#[0-9A-Fa-f]{6}$/;
  var EMOJI = /^\p{Extended_Pictographic}️?$/u;
  var WRAP = /^~[^~]*~$/;
  var MARK_CAPTION = /\$(CellStyle|RowStyle)$/;
  var MIN_CONTRAST = 4.5;
  var COLLAPSE_ID = 'bcb-stylemarks-collapse';
  var PREFIX_ID = 'bcb-stylemarks-symbols';

  /* ----------------------------------------------------------- parsing */

  function colour(value) {
    if (HEX.test(value)) return value.toUpperCase();
    var name = value.toLowerCase();
    return NAME_SET[name] ? name : null;
  }

  function emoji(value) {
    return value.length <= 4 && EMOJI.test(value) ? value : null;
  }

  /**
   * Reads one marker. Returns { ok: false } for anything outside the grammar;
   * an empty marker is a valid "no styling".
   */
  function parse(text) {
    var t = String(text == null ? '' : text).trim();
    var out = { ok: true, fg: null, bg: null, st: '', pre: null, suf: null, tags: false };
    if (t === '') return out;
    if (!WRAP.test(t)) return { ok: false };
    var parts = t.slice(1, -1).split(';');
    for (var i = 0; i < parts.length; i++) {
      // A bare word: `tags` asks for the source value to be shown as chips.
      if (parts[i] === 'tags') { out.tags = true; continue; }
      var eq = parts[i].indexOf('=');
      if (eq < 1) return { ok: false };
      var key = parts[i].slice(0, eq);
      var value = parts[i].slice(eq + 1);
      if (key === 'fg' || key === 'bg') {
        var c = colour(value);
        if (!c) return { ok: false };
        out[key] = c;
      } else if (key === 'st') {
        if (!value || !/^[BIUS]+$/.test(value)) return { ok: false };
        out.st = value;
      } else if (key === 'pre' || key === 'suf') {
        var e = emoji(value);
        if (!e) return { ok: false };
        out[key] = e;
      } else {
        return { ok: false };
      }
    }
    return out;
  }

  /* --------------------------------------------------------- contrast */

  /**
   * A colour string as RGB. One canvas per document, and each distinct value
   * is read once: the grid asks for the same few colours on every pass.
   */
  function rgbOf(doc, value) {
    var cache = doc.__bcbRgb || (doc.__bcbRgb = {});
    if (cache[value]) return cache[value];
    var ctx = doc.__bcbCtx || (doc.__bcbCtx = doc.createElement('canvas').getContext('2d', { willReadFrequently: true }));
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    var px = ctx.getImageData(0, 0, 1, 1).data;
    var rgb = [px[0], px[1], px[2]];
    cache[value] = rgb;
    return rgb;
  }

  function luminance(rgb) {
    function lin(c) {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  }

  function contrast(a, b) {
    var x = luminance(a);
    var y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  /** Black or white, whichever reads better on the given background. */
  function readableText(bgRgb) {
    var black = contrast([0, 0, 0], bgRgb);
    var white = contrast([255, 255, 255], bgRgb);
    return black >= white ? '#000000' : '#FFFFFF';
  }

  /* -------------------------------------------------------- the grid */

  function label(th) {
    return th.getAttribute('abbr') || th.textContent.trim();
  }

  function isSelected(row) {
    return row.getAttribute('aria-selected') === 'true';
  }

  /** The marker columns of a table, by header position; null when none is usable. */
  function markerLayout(table) {
    var ths = table.querySelectorAll('thead th');
    var labels = [];
    var i;
    for (i = 0; i < ths.length; i++) labels.push(label(ths[i]));
    var count = {};
    labels.forEach(function (l) { if (MARK_CAPTION.test(l)) count[l] = (count[l] || 0) + 1; });
    var amount = labels.indexOf('Amount');
    var cell = labels.indexOf('Amount$CellStyle');
    var row = labels.indexOf('Row$RowStyle');
    if (amount < 0 || cell < 0) return null;
    // Every unique $CellStyle companion sits right after its column: that
    // column is the one a `tags` marker turns into chips.
    var tagPairs = [];
    labels.forEach(function (l, idx) {
      if (/\$CellStyle$/.test(l) && count[l] === 1 && idx > 0) {
        tagPairs.push({ companion: idx, source: idx - 1 });
      }
    });
    return {
      size: ths.length,
      amount: amount,
      cell: count['Amount$CellStyle'] === 1 ? cell : -1,
      row: count['Row$RowStyle'] === 1 ? row : -1,
      tagPairs: tagPairs,
      markers: labels.map(function (l, idx) { return MARK_CAPTION.test(l) ? idx : -1; })
        .filter(function (idx) { return idx >= 0; })
    };
  }

  /**
   * BC's edit mode shows a visible text input for the active cell; in view
   * mode the only inputs are the hidden selection checkboxes.
   */
  function inEditMode(table) {
    var inputs = table.querySelectorAll('tbody input');
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].type !== 'checkbox' && inputs[i].getBoundingClientRect().width > 0) return true;
    }
    return false;
  }

  /**
   * Shows the cell's value as chips: BC's own text is hidden, and the chips
   * are added beside it (BC reuses its own element, so nothing is put inside
   * it). Tags come from the value split on , ; | ; text only, no markup. An
   * edit-mode cell (it holds an input) is left alone.
   */
  function chipCell(cell) {
    var span = cell.querySelector('span.stringcontrol-read');
    if (!span || cell.querySelector('input')) return;
    var tags = span.textContent.split(/[,;|]/).map(function (t) { return t.trim(); })
      .filter(function (t) { return t !== ''; }).slice(0, 8);
    if (!tags.length) return;
    var doc = cell.ownerDocument;
    span.style.display = 'none';
    var box = doc.createElement('span');
    box.className = 'bcb-stylemarks-chips';
    // Centred on the row line: the box fills the cell and centres its chips
    // (no style on the cell itself, which BC reuses).
    box.style.cssText = 'display:flex;align-items:center;gap:4px;height:100%;max-width:100%;overflow:hidden;line-height:16px';
    tags.forEach(function (tag) {
      var chip = doc.createElement('span');
      chip.textContent = tag;
      // Neutral chips: no colour per tag.
      chip.style.cssText = 'padding:0 6px;border-radius:10px;font-size:11px;line-height:16px;white-space:nowrap;color:#201F1E;background:#EDEBE9';
      box.appendChild(chip);
    });
    cell.appendChild(box);
  }

  function clearRow(row) {
    for (var c = 0; c < row.children.length; c++) {
      var cell = row.children[c];
      cell.style.removeProperty('background-color');
      var chips = cell.querySelectorAll('.bcb-stylemarks-chips');
      for (var k = 0; k < chips.length; k++) chips[k].remove();
      var spans = cell.querySelectorAll('span.stringcontrol-read');
      for (var s = 0; s < spans.length; s++) {
        spans[s].style.removeProperty('display');
        spans[s].style.removeProperty('color');
        spans[s].style.removeProperty('font-weight');
        spans[s].style.removeProperty('font-style');
        spans[s].style.removeProperty('text-decoration');
        spans[s].removeAttribute('data-bcb-pre');
        spans[s].removeAttribute('data-bcb-suf');
      }
    }
  }

  /**
   * Styles one table. Read first, then write: the markers are read for every
   * row, then the styles are set. Selected rows are left to BC.
   */
  function paintTable(table, layout) {
    var doc = table.ownerDocument;
    var rows = table.querySelectorAll('tbody tr');
    var editing = inEditMode(table);
    var todo = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row.children.length < layout.size) continue;
      var tagSources = [];
      // In edit mode the original text stays, so the value can be changed.
      for (var p = 0; p < layout.tagPairs.length && !editing; p++) {
        var pair = layout.tagPairs[p];
        var tagMarker = parse(row.children[pair.companion].textContent);
        if (tagMarker.ok && tagMarker.tags) tagSources.push(pair.source);
      }
      todo.push({
        row: row,
        cell: layout.cell >= 0 ? parse(row.children[layout.cell].textContent) : { ok: false },
        rowStyle: layout.row >= 0 ? parse(row.children[layout.row].textContent) : { ok: false },
        tagSources: tagSources
      });
    }
    for (i = 0; i < todo.length; i++) clearRow(todo[i].row);
    var painted = 0;
    var stepped = 0;
    for (i = 0; i < todo.length; i++) {
      var item = todo[i];
      // A selected row keeps its text colour and flags; only its backgrounds
      // step aside, so BC's selection colour shows.
      var selected = isSelected(item.row);
      if (selected) stepped++;
      var did = false;
      var c;
      // The row style: background, text colour and strikethrough reach every cell.
      if (item.rowStyle.ok && (item.rowStyle.bg || item.rowStyle.fg || item.rowStyle.st)) {
        for (c = 0; c < item.row.children.length; c++) {
          var rowCell = item.row.children[c];
          if (item.rowStyle.bg && !selected) rowCell.style.setProperty('background-color', item.rowStyle.bg, 'important');
          var rowSpans = rowCell.querySelectorAll('span.stringcontrol-read');
          for (var rs = 0; rs < rowSpans.length; rs++) {
            if (item.rowStyle.fg) rowSpans[rs].style.setProperty('color', item.rowStyle.fg, 'important');
            if (item.rowStyle.st.indexOf('S') >= 0) rowSpans[rs].style.setProperty('text-decoration', 'line-through', 'important');
          }
        }
        did = true;
      }
      // The cell style: only the amount cell, and only when its caption is unique (fail closed).
      if (item.cell.ok) {
        var amount = item.row.children[layout.amount];
        var span = amount.querySelector('span.stringcontrol-read');
        var cell = item.cell;
        if (span) {
          if (cell.fg) span.style.setProperty('color', cell.fg, 'important');
          if (cell.st) {
            span.style.setProperty('font-weight', cell.st.indexOf('B') >= 0 ? 'bold' : 'normal', 'important');
            span.style.setProperty('font-style', cell.st.indexOf('I') >= 0 ? 'italic' : 'normal', 'important');
            var deco = cell.st.indexOf('U') >= 0 ? 'underline' : (cell.st.indexOf('S') >= 0 ? 'line-through' : 'none');
            span.style.setProperty('text-decoration', deco, 'important');
          }
          if (cell.pre) span.setAttribute('data-bcb-pre', cell.pre);
          if (cell.suf) span.setAttribute('data-bcb-suf', cell.suf);
        }
        if (cell.bg && !selected) amount.style.setProperty('background-color', cell.bg, 'important');
        did = true;
      }
      // Tags: the source cell shows chips (for selected rows too; text, not background).
      for (c = 0; c < item.tagSources.length; c++) {
        chipCell(item.row.children[item.tagSources[c]]);
        did = true;
      }
      if (did && !selected) painted++;
    }
    contrastPass(table, todo);
    return { painted: painted, stepped: stepped };
  }

  /**
   * The solid background behind a cell: the cell's own, else the nearest
   * ancestor with one. Transparent means nothing set; the page is white then.
   */
  function backdropOf(cell, win) {
    var doc = cell.ownerDocument;
    var node = cell;
    while (node && node.nodeType === 1) {
      var bg = win.getComputedStyle(node).backgroundColor;
      if (bg && bg !== 'transparent' && !/^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(bg)) {
        return rgbOf(doc, bg);
      }
      node = node.parentElement;
    }
    return [255, 255, 255];
  }

  /** Text below 4.5:1 on its own background flips to black or white. */
  function contrastPass(table, todo) {
    var doc = table.ownerDocument;
    var win = doc.defaultView || window;
    for (var i = 0; i < todo.length; i++) {
      var row = todo[i].row;
      if (isSelected(row)) continue;
      for (var c = 0; c < row.children.length; c++) {
        var cell = row.children[c];
        var spans = cell.querySelectorAll('span.stringcontrol-read');
        for (var s = 0; s < spans.length; s++) {
          var fg = rgbOf(doc, win.getComputedStyle(spans[s]).color);
          var backdrop = backdropOf(cell, win);
          if (contrast(fg, backdrop) < MIN_CONTRAST) {
            spans[s].style.setProperty('color', readableText(backdrop), 'important');
          }
        }
      }
    }
  }

  /** Hides the marker columns (their text stays in the DOM); scoped to tagged tables. */
  function collapseCss(tables) {
    var rules = [];
    tables.forEach(function (t, n) {
      var layout = markerLayout(t);
      if (!layout) return;
      layout.markers.forEach(function (idx) {
        rules.push('table[data-bcb-marks="' + n + '"] thead th:nth-child(' + (idx + 1) + '),' +
          'table[data-bcb-marks="' + n + '"] tbody td:nth-child(' + (idx + 1) + ')');
      });
    });
    return rules.length
      ? rules.join(',\n') + ' { width: 0 !important; min-width: 0 !important; max-width: 0 !important;' +
        ' padding: 0 !important; border: 0 !important; overflow: hidden !important; }\n' +
        'span.stringcontrol-read[data-bcb-pre]::before { content: attr(data-bcb-pre) " "; }\n' +
        'span.stringcontrol-read[data-bcb-suf]::after { content: " " attr(data-bcb-suf); }'
      : '';
  }

  /* ------------------------------------------------------- the watcher */

  /**
   * Attaches to a document (the BC client frame). Returns { detach }.
   * Only marker tables are watched; each gets a childList observer on its body
   * and click / keyup listeners on the body, which BC rebuilds on change.
   */
  function attach(doc) {
    var win = doc.defaultView || window;
    var watched = [];
    var styleEl = null;

    function tablesWithMarkers() {
      return Array.prototype.filter.call(doc.querySelectorAll('table'), function (t) {
        return markerLayout(t) !== null;
      });
    }

    function refresh() {
      var tables = tablesWithMarkers();
      tables.forEach(function (t, n) { t.setAttribute('data-bcb-marks', String(n)); });
      var css = collapseCss(tables);
      // No marker tables: nothing is added to the page at all.
      if (!css) {
        if (styleEl) { styleEl.remove(); styleEl = null; }
        return;
      }
      if (!styleEl) {
        styleEl = doc.createElement('style');
        styleEl.id = COLLAPSE_ID;
        doc.head.appendChild(styleEl);
      }
      styleEl.textContent = css;
      tables.forEach(function (t) {
        var layout = markerLayout(t);
        if (layout) paintTable(t, layout);
      });
    }

    function watch(table) {
      var body = table.querySelector('tbody');
      if (!body || body.__bcbStyleMarks) return;
      var timer = null;
      var schedule = function () {
        win.clearTimeout(timer);
        timer = win.setTimeout(refresh, 0);
      };
      var observer = new win.MutationObserver(schedule);
      observer.observe(body, { childList: true });
      // One pass per click, after BC has moved the selection (the rebuild
      // observer covers the rest).
      body.addEventListener('click', function () {
        win.setTimeout(refresh, 120);
      }, true);
      body.addEventListener('keyup', schedule, true);
      body.__bcbStyleMarks = observer;
      watched.push({ body: body, observer: observer });
    }

    var seen = [];

    // Called on each pass of the shared loop: when the marker tables are the
    // same as last time, it stops after one header-free comparison.
    // The signature is the table, its body and the body's row count: BC may
    // fill an empty body, or replace it, without replacing the table.
    function scan() {
      var tables = tablesWithMarkers();
      var sig = tables.map(function (t) {
        var body = t.querySelector('tbody');
        return { table: t, body: body, rows: body ? body.children.length : 0 };
      });
      var same = sig.length === seen.length && sig.every(function (s, i) {
        return s.table === seen[i].table && s.body === seen[i].body && s.rows === seen[i].rows;
      });
      if (same) return;
      seen = sig;
      refresh();
      tables.forEach(watch);
    }

    scan();

    // Copy: BC's own copy handler writes the whole row, marker columns
    // included, during the copy event and stops that event from reaching us.
    // So this listener only reads the marker-free text when the event starts,
    // and writes it to the clipboard after BC's handler has finished. It
    // does nothing unless a marker grid has a selected row.
    function onCopy() {
      var tables = tablesWithMarkers();
      var parts = [];
      tables.forEach(function (t) {
        var text = copyText(t);
        if (text !== null) parts.push(text);
      });
      if (!parts.length) return;
      var text = parts.join('\n');
      win.setTimeout(function () {
        var clipboard = win.navigator && win.navigator.clipboard;
        if (clipboard && clipboard.writeText) clipboard.writeText(text).catch(function () {});
      }, 0);
    }
    win.addEventListener('copy', onCopy, true);

    return {
      scan: scan,
      detach: function () {
        win.removeEventListener('copy', onCopy, true);
        seen = [];
        watched.forEach(function (w) {
          w.observer.disconnect();
          delete w.body.__bcbStyleMarks;
        });
        watched = [];
        var css = doc.getElementById(COLLAPSE_ID);
        if (css) css.remove();
        Array.prototype.forEach.call(doc.querySelectorAll('[data-bcb-marks]'), function (t) {
          t.removeAttribute('data-bcb-marks');
        });
        Array.prototype.forEach.call(doc.querySelectorAll('tbody tr'), clearRow);
        styleEl = null;
      }
    };
  }

  /* --------------------------------------------------------------- copy */

  /**
   * The text a copy of the selected rows should carry: the visible data
   * columns, without the marker columns, tab-separated, header first. Null on
   * a table without markers or without a selected row, so BC's copy stands.
   * (Attaching this to the copy event is a separate decision; see the notes in
   * the change description.)
   */
  function copyText(table) {
    var layout = markerLayout(table);
    if (!layout) return null;
    var ths = table.querySelectorAll('thead th');
    var keep = [];
    for (var i = 0; i < ths.length; i++) {
      var l = label(ths[i]);
      if (!ths[i].classList.contains('ms-nav-hidden') && !MARK_CAPTION.test(l) && l !== '') keep.push(i);
    }
    var rows = Array.prototype.filter.call(table.querySelectorAll('tbody tr'), function (r) {
      return r.children.length >= layout.size && isSelected(r);
    });
    if (!rows.length) return null;
    // Every cell by its position in the row, then only the kept positions.
    function pick(all) {
      return keep.map(function (k) { return String(all[k] == null ? '' : all[k]).replace(/\s+/g, ' ').trim(); }).join('\t');
    }
    var headers = [];
    for (i = 0; i < ths.length; i++) headers.push(label(ths[i]));
    var out = [pick(headers)];
    rows.forEach(function (r) {
      var cells = [];
      for (var c = 0; c < r.children.length; c++) {
        // BC's own text, not the chips (which repeat it as separate words).
        var sp = r.children[c].querySelector('span.stringcontrol-read');
        cells.push(sp ? sp.textContent : r.children[c].textContent);
      }
      out.push(pick(cells));
    });
    return out.join('\n');
  }

  BCBuddy.StyleMarks = {
    CSS_NAMES: CSS_NAMES,
    parse: parse,
    contrast: contrast,
    readableText: readableText,
    markerLayout: markerLayout,
    paintTable: paintTable,
    copyText: copyText,
    attach: attach,
    MIN_CONTRAST: MIN_CONTRAST
  };
})();
