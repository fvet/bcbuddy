// Style markers: colours that an AL app sends as text
//
// An AL page can only use the seven styles BC ships. A companion column
// (captioned `<Field>$CellStyle` or `$RowStyle`, locked so no translation
// changes the caption) carries a marker as its text instead, e.g.
// `fg=#A4262C;bg=#FFF4CE;st=B;pre=⚠`. This module reads that text, applies
// it to the grid and hides the companion columns. It is off by default and
// undocumented on purpose (beta); see the switch in the options page.
//
// Grammar (anything else gets no styling):
//   key=value;key=value
//   fg, bg   a colour: #RRGGBB, or a CSS colour name from CSS_NAMES
//   st       any of B (bold), I (italic), U (underline), S (strikethrough)
//   pre, suf short text shown before / after the value: an emoji, a symbol,
//            a bracket or a few words, e.g. ⚠  ≈  (  )  (info). At most 20
//            characters, no control or direction-changing characters, and no
//            ; (it separates the pairs). A space is put
//            between the text and the value, except after an opening bracket
//            and before a closing bracket, % or punctuation, so ( ... ) and
//            540,00% sit tight against the value.
// A marker is only styling. Nothing from it becomes HTML or CSS text: colours
// go through setProperty, pre and suf through a data attribute read by ::before
// and ::after, which takes text only.
//
// Rules (match the tests in tests/test-stylemarks.html):
//   - A marker sets only the properties it names; the rest is BC's own style.
//   - In the row you are editing BC shows a value as an input: it takes the
//     same styling, with the emoji on its cell, placed next to the input's
//     text where the other rows have it.
//   - The field that has the focus gets no marker styling at all: it is what
//     you are typing in. It gets it back when the focus moves on.
//   - A selected row (aria-selected="true") keeps BC's selection colour: its
//     markers step aside, the text colour and flags stay.
//   - Text that falls below WCAG AA contrast (4.5:1) on its background becomes
//     black or white, whichever reads better.
//   - A caption that appears twice in one grid is not matched (fail closed):
//     no colour from either column, and the columns are still hidden.
//   - No marker columns on the grid: nothing happens at all.
//
// Cost: the header is read once per grid render and the rows once per change
// to the body (childList on the tbody, and clicks, key presses or a focus
// move inside it).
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
  // Marker text: no control characters, no line or paragraph separators, no
  // bidi controls (they could make the value read backwards).
  var MARK_TEXT = /^[^\p{Cc}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]+$/u;
  var MARK_MAX = 20;
  // No gap between a prefix and the value after an opening bracket or quote,
  // nor between the value and a suffix that is a closing bracket, %, ° or punctuation.
  var TIGHT_AFTER_PRE = /[\p{Ps}\p{Pi}]$/u;
  var TIGHT_BEFORE_SUF = /^[\p{Pe}\p{Pf}%\u2030\u00B0,.:!?]/u;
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

  function markText(value) {
    var t = value.trim();
    return t && t.length <= MARK_MAX && MARK_TEXT.test(t) ? t : null;
  }

  /**
   * Reads one marker. Returns { ok: false } for anything outside the grammar;
   * an empty marker is a valid "no styling".
   */
  function parse(text) {
    var t = String(text == null ? '' : text).trim();
    var out = { ok: true, fg: null, bg: null, st: '', pre: null, suf: null };
    if (t === '') return out;
    var parts = t.split(';');
    for (var i = 0; i < parts.length; i++) {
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
        var e = markText(value);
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

  // A cell's value: BC shows it as text, or, for an editable field of the row
  // you are on, as an input. Both carry the styling.
  var VALUE_SEL = 'span.stringcontrol-read, input.stringcontrol-edit';

  function markerText(cell) {
    var input = cell.querySelector('input.stringcontrol-edit');
    return input ? input.value : cell.textContent;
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
    // Every unique $CellStyle companion sits right after its column: that
    // column is the source its marker colours (fail closed on a duplicate).
    var cellPairs = [];
    labels.forEach(function (l, idx) {
      if (/\$CellStyle$/.test(l) && count[l] === 1 && idx > 0) {
        cellPairs.push({ companion: idx, source: idx - 1 });
      }
    });
    var row = labels.indexOf('Row$RowStyle');
    var rowOk = row >= 0 && count['Row$RowStyle'] === 1;
    if (!cellPairs.length && !rowOk) return null;
    return {
      size: ths.length,
      cellPairs: cellPairs,
      row: rowOk ? row : -1,
      markers: labels.map(function (l, idx) { return MARK_CAPTION.test(l) ? idx : -1; })
        .filter(function (idx) { return idx >= 0; })
    };
  }


  /* ------------------------------------------------ emoji beside an input
   * An input cannot hold its emoji, so the cell does, and it must end up where
   * the other rows have it: against the text, inside BC's own padding. The
   * text and the emoji are measured, and the input is padded by the room a
   * suffix (or, left aligned, a prefix) takes. Only inputs with an emoji are
   * measured (the row being edited). All reads first, then the writes; the
   * values written are numbers of pixels.
   */
  var PLACE_PROPS = ['--bcb-pre-left', '--bcb-pre-right', '--bcb-suf-left', '--bcb-suf-right',
    '--bcb-pre-pad', '--bcb-suf-pad', '--bcb-mark-size'];

  function placeMarks(doc, edits) {
    var win = doc.defaultView || window;
    var measured = edits.map(function (e) {
      // Read while the input still has BC's own padding (clearRow ran first).
      var cs = win.getComputedStyle(e.input);
      var ctx = doc.__bcbCtx || (doc.__bcbCtx = doc.createElement('canvas').getContext('2d', { willReadFrequently: true }));
      ctx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      var cell = e.cell.getBoundingClientRect();
      var box = e.input.getBoundingClientRect();
      var gap = ctx.measureText(' ').width;
      return {
        cell: e.cell,
        size: cs.fontSize,
        atRight: cs.textAlign === 'right' || cs.textAlign === 'end',
        text: ctx.measureText(e.input.value).width,
        gap: gap,
        // The width of the text plus its gap to the value (none when tight).
        pre: e.pre ? ctx.measureText(e.pre).width + (e.preTight ? 0 : gap) : 0,
        suf: e.suf ? ctx.measureText(e.suf).width + (e.sufTight ? 0 : gap) : 0,
        preGap: e.preTight ? 0 : gap,
        sufGap: e.sufTight ? 0 : gap,
        width: cell.width,
        padLeft: parseFloat(cs.paddingLeft) || 0,
        padRight: parseFloat(cs.paddingRight) || 0,
        // From the cell's edge to where the input's padding starts.
        edgeLeft: box.left - cell.left + (parseFloat(cs.borderLeftWidth) || 0),
        edgeRight: cell.right - box.right + (parseFloat(cs.borderRightWidth) || 0)
      };
    });
    measured.forEach(function (m) {
      // Never outside the cell, also when the value is wider than the box.
      function px(n) { return Math.round(Math.max(0, Math.min(n, m.width - 20)) * 10) / 10 + 'px'; }
      var style = m.cell.style;
      style.setProperty('--bcb-mark-size', m.size);
      if (m.suf) {
        style.setProperty('--bcb-suf-pad', px(m.padRight + m.suf));
        m.cell.setAttribute('data-bcb-suf-pad', '');
      }
      if (m.atRight) {
        style.setProperty('--bcb-suf-right', px(m.edgeRight + m.padRight));
        style.setProperty('--bcb-pre-left', 'auto');
        style.setProperty('--bcb-pre-right', px(m.edgeRight + m.padRight + m.suf + m.text + m.preGap));
      } else {
        style.setProperty('--bcb-pre-left', px(m.edgeLeft + m.padLeft));
        style.setProperty('--bcb-suf-left', px(m.edgeLeft + m.padLeft + m.pre + m.text + m.sufGap));
        style.setProperty('--bcb-suf-right', 'auto');
        if (m.pre) {
          style.setProperty('--bcb-pre-pad', px(m.padLeft + m.pre));
          m.cell.setAttribute('data-bcb-pre-pad', '');
        }
      }
    });
  }

  /* ------------------------------------------------- backgrounds, hover-aware
   * A marker background is a custom property read by one stylesheet rule. The
   * rule applies only while the cell is not hovered, so BC's own hover colour
   * (the teal) shows on a marked cell exactly as on an unmarked one. Nothing
   * is copied from BC's theme. The rule is !important because some BC cells
   * (the action-menu cell) are transparent through their own rule; without it
   * those cells lost their colour.
   */
  var BG_STYLE_ID = 'bcb-stylemarks-bg';

  /** Adds the stylesheet rule once per document. */
  function ensureBgStyle(doc) {
    if (doc.getElementById(BG_STYLE_ID)) return;
    var st = doc.createElement('style');
    st.id = BG_STYLE_ID;
    st.textContent = 'td[data-bcb-bg]:not(:hover) { background-color: var(--bcb-bg) !important; }';
    doc.head.appendChild(st);
  }

  function setBg(cell, colour) {
    cell.setAttribute('data-bcb-bg', '');
    cell.style.setProperty('--bcb-bg', colour);
  }

  function clearBg(cell) {
    cell.removeAttribute('data-bcb-bg');
    cell.style.removeProperty('--bcb-bg');
  }

  function clearRow(row) {
    for (var c = 0; c < row.children.length; c++) {
      var cell = row.children[c];
      clearBg(cell);
      cell.removeAttribute('data-bcb-edit-pre');
      cell.removeAttribute('data-bcb-edit-suf');
      cell.removeAttribute('data-bcb-edit-pre-tight');
      cell.removeAttribute('data-bcb-edit-suf-tight');
      cell.removeAttribute('data-bcb-pre-pad');
      cell.removeAttribute('data-bcb-suf-pad');
      for (var p = 0; p < PLACE_PROPS.length; p++) cell.style.removeProperty(PLACE_PROPS[p]);
      var spans = cell.querySelectorAll(VALUE_SEL);
      for (var s = 0; s < spans.length; s++) {
        spans[s].style.removeProperty('display');
        spans[s].style.removeProperty('color');
        spans[s].style.removeProperty('font-weight');
        spans[s].style.removeProperty('font-style');
        spans[s].style.removeProperty('text-decoration');
        spans[s].removeAttribute('data-bcb-pre');
        spans[s].removeAttribute('data-bcb-suf');
        spans[s].removeAttribute('data-bcb-pre-tight');
        spans[s].removeAttribute('data-bcb-suf-tight');
      }
    }
  }

  /**
   * Styles one table. Read first, then write: the markers are read for every
   * row, then the styles are set. Selected rows are left to BC.
   */
  function paintTable(table, layout) {
    var doc = table.ownerDocument;
    ensureBgStyle(doc);
    var rows = table.querySelectorAll('tbody tr');
    var todo = [];
    var i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row.children.length < layout.size) continue;
      todo.push({
        row: row,
        cells: layout.cellPairs.map(function (pair) {
          return { source: pair.source, marker: parse(markerText(row.children[pair.companion])) };
        }),
        rowStyle: layout.row >= 0 ? parse(markerText(row.children[layout.row])) : { ok: false }
      });
    }
    for (i = 0; i < todo.length; i++) clearRow(todo[i].row);
    var painted = 0;
    var stepped = 0;
    var edits = [];
    var focused = doc.activeElement;
    for (i = 0; i < todo.length; i++) {
      var item = todo[i];
      // A selected row keeps its text colour and flags; only its backgrounds
      // step aside, so BC's selection colour shows.
      var selected = isSelected(item.row);
      if (selected) stepped++;
      var did = false;
      var c;
      // The row style: background, text colour and the B, I, U, S flags reach every cell
      // (a cell style on top of it wins for the cell it names).
      if (item.rowStyle.ok && (item.rowStyle.bg || item.rowStyle.fg || item.rowStyle.st)) {
        for (c = 0; c < item.row.children.length; c++) {
          var rowCell = item.row.children[c];
          if (item.rowStyle.bg && !selected) setBg(rowCell, item.rowStyle.bg);
          var rowSpans = rowCell.querySelectorAll(VALUE_SEL);
          for (var rs = 0; rs < rowSpans.length; rs++) {
            if (rowSpans[rs] === focused) continue;
            if (item.rowStyle.fg) rowSpans[rs].style.setProperty('color', item.rowStyle.fg, 'important');
            var rst = item.rowStyle.st;
            if (rst.indexOf('B') >= 0) rowSpans[rs].style.setProperty('font-weight', 'bold', 'important');
            if (rst.indexOf('I') >= 0) rowSpans[rs].style.setProperty('font-style', 'italic', 'important');
            var rdeco = (rst.indexOf('U') >= 0 ? 'underline ' : '') + (rst.indexOf('S') >= 0 ? 'line-through' : '');
            if (rdeco) rowSpans[rs].style.setProperty('text-decoration', rdeco.trim(), 'important');
          }
        }
        did = true;
      }
      // The cell style: only the amount cell, and only when its caption is unique (fail closed).
      for (var k = 0; k < item.cells.length; k++) {
        if (!item.cells[k].marker.ok) continue;
        var target = item.row.children[item.cells[k].source];
        var span = target.querySelector(VALUE_SEL);
        var cell = item.cells[k].marker;
        if (span && span !== focused) {
          if (cell.fg) span.style.setProperty('color', cell.fg, 'important');
          if (cell.st) {
            span.style.setProperty('font-weight', cell.st.indexOf('B') >= 0 ? 'bold' : 'normal', 'important');
            span.style.setProperty('font-style', cell.st.indexOf('I') >= 0 ? 'italic' : 'normal', 'important');
            var deco = cell.st.indexOf('U') >= 0 ? 'underline' : (cell.st.indexOf('S') >= 0 ? 'line-through' : 'none');
            span.style.setProperty('text-decoration', deco, 'important');
          }
          // An input has no ::before or ::after, so its cell carries the emoji.
          var editing = span.tagName === 'INPUT';
          var host = editing ? target : span;
          var preTight = !!cell.pre && TIGHT_AFTER_PRE.test(cell.pre);
          var sufTight = !!cell.suf && TIGHT_BEFORE_SUF.test(cell.suf);
          var base = editing ? 'data-bcb-edit-' : 'data-bcb-';
          if (cell.pre) {
            host.setAttribute(base + 'pre', cell.pre);
            if (preTight) host.setAttribute(base + 'pre-tight', '');
          }
          if (cell.suf) {
            host.setAttribute(base + 'suf', cell.suf);
            if (sufTight) host.setAttribute(base + 'suf-tight', '');
          }
          if (editing && (cell.pre || cell.suf)) {
            edits.push({ cell: target, input: span, pre: cell.pre, suf: cell.suf, preTight: preTight, sufTight: sufTight });
          }
        }
        if (cell.bg && !selected) setBg(target, cell.bg);
        did = true;
      }
      if (did && !selected) painted++;
    }
    contrastPass(table, todo);
    placeMarks(doc, edits);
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

  /**
   * Only a selected row is checked: its background is BC's selection colour,
   * which the author cannot know, so text that fails 4.5:1 on it flips to
   * black or white. The background is read from the page (backdropOf), not
   * set here. An unselected row keeps the colours the author sent.
   */
  function contrastPass(table, todo) {
    var doc = table.ownerDocument;
    var win = doc.defaultView || window;
    for (var i = 0; i < todo.length; i++) {
      var row = todo[i].row;
      if (!isSelected(row)) continue;
      for (var c = 0; c < row.children.length; c++) {
        var cell = row.children[c];
        var spans = cell.querySelectorAll(VALUE_SEL);
        for (var s = 0; s < spans.length; s++) {
          if (spans[s] === doc.activeElement) continue;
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
    var captions = [];
    tables.forEach(function (t, n) {
      var layout = markerLayout(t);
      if (!layout) return;
      // BC gives each header caption an inline min-width worked out while the
      // marker columns still had their width. Collapsing them afterwards
      // leaves those minimums too wide, and a right-aligned caption (a number
      // column) then sticks out past its cell and sits off its values. Without
      // a minimum the caption is as wide as BC makes it with nothing to hide.
      captions.push('table[data-bcb-marks="' + n + '"] thead th > div.columncaption');
      layout.markers.forEach(function (idx) {
        rules.push('table[data-bcb-marks="' + n + '"] thead th:nth-child(' + (idx + 1) + '),' +
          'table[data-bcb-marks="' + n + '"] tbody td:nth-child(' + (idx + 1) + ')');
      });
    });
    return rules.length
      ? captions.join(',\n') + ' { min-width: 0 !important; }\n' +
        rules.join(',\n') + ' { width: 0 !important; min-width: 0 !important; max-width: 0 !important;' +
        ' padding: 0 !important; border: 0 !important; overflow: hidden !important; }\n' +
        'span.stringcontrol-read[data-bcb-pre]::before { content: attr(data-bcb-pre) " "; }\n' +
        'span.stringcontrol-read[data-bcb-suf]::after { content: " " attr(data-bcb-suf); }\n' +
        'span.stringcontrol-read[data-bcb-pre-tight]::before { content: attr(data-bcb-pre); }\n' +
        'span.stringcontrol-read[data-bcb-suf-tight]::after { content: attr(data-bcb-suf); }\n' +
        // The row being edited: the emoji lies over the input, which keeps its
        // size; placeMarks moves it next to the text.
        'td[data-bcb-edit-pre], td[data-bcb-edit-suf] { position: relative; }\n' +
        'td[data-bcb-edit-pre]::before, td[data-bcb-edit-suf]::after { position: absolute; top: 50%;' +
        ' transform: translateY(-50%); pointer-events: none; font-size: var(--bcb-mark-size, inherit); }\n' +
        'td[data-bcb-edit-pre]::before { content: attr(data-bcb-edit-pre); left: var(--bcb-pre-left, 4px); right: var(--bcb-pre-right, auto); }\n' +
        'td[data-bcb-edit-suf]::after { content: attr(data-bcb-edit-suf); left: var(--bcb-suf-left, auto); right: var(--bcb-suf-right, 4px); }\n' +
        'td[data-bcb-pre-pad] input.stringcontrol-edit { padding-left: var(--bcb-pre-pad) !important; }\n' +
        'td[data-bcb-suf-pad] input.stringcontrol-edit { padding-right: var(--bcb-suf-pad) !important; }'
      : '';
  }

  /* ------------------------------------------------------- the watcher */

  /**
   * Attaches to a document (the BC client frame). Returns { detach }.
   * Only marker tables are watched; each gets a childList observer on its body
   * and click / keyup listeners on the body, which BC rebuilds on change.
   */
  function attach(doc, options) {
    var win = doc.defaultView || window;
    // Only a copy the person started (Ctrl+C, BC's own copy action) is looked
    // at; a copy event a page makes up is not. The tests pass their own check,
    // as their events are made up.
    var trusted = (options && options.trusted) || function (event) { return event.isTrusted; };
    var watched = [];
    var styleEl = null;
    // Set on switch-off: a frame or timer still pending must not paint again.
    var detached = false;

    function tablesWithMarkers() {
      return Array.prototype.filter.call(doc.querySelectorAll('table'), function (t) {
        return markerLayout(t) !== null;
      });
    }

    function refresh() {
      if (detached) return;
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
      // A rebuilt row is styled before the browser paints it: the observer runs
      // as a microtask right after BC's change (a timer would paint the rows
      // first, which is the flash on a fast scroll). Once per BC change, not per row.
      var observer = new win.MutationObserver(refresh);
      observer.observe(body, { childList: true });
      // One pass per click, after BC has moved the selection (the rebuild
      // observer covers the rest).
      // The refresh runs in the frame right after the click, before the browser
      // paints: BC's new selection never shows without the markers (no flash).
      // The timer is a safety net for a selection BC sets a little later; a
      // second pass that finds the same state changes nothing on screen.
      var onClick = function () {
        win.requestAnimationFrame(refresh);
        win.setTimeout(refresh, 120);
      };
      // BC swaps a cell's text for an input (and back) inside the row, which the
      // childList observer on the body does not see. The focus that follows
      // does: one pass per field entered, before the next paint.
      var frame = 0;
      var onFocus = function () {
        win.cancelAnimationFrame(frame);
        frame = win.requestAnimationFrame(refresh);
      };
      // Copy: BC fills in the clipboard in a listener on this same body and
      // stops the event there (live client, 2026-12-26). Ours is added when the
      // copy starts, so it runs after BC's, and takes the marker columns out of
      // what BC copied (stripCopy). It sits on the grid only: a copy from a
      // field, another list or a dialog never comes here.
      var onCopied = function (event) {
        body.removeEventListener('copy', onCopied);
        if (!detached) stripCopy(event.clipboardData);
      };
      var onCopy = function (event) {
        if (trusted(event)) body.addEventListener('copy', onCopied);
      };
      // focusout: focus that leaves the grid gives the field its styling back.
      var listeners = [['click', onClick], ['keyup', schedule], ['focusin', onFocus], ['focusout', onFocus],
        ['copy', onCopy]];
      listeners.forEach(function (l) { body.addEventListener(l[0], l[1], true); });
      body.__bcbStyleMarks = observer;
      watched.push({ body: body, observer: observer, listeners: listeners });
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

    return {
      scan: scan,
      detach: function () {
        detached = true;
        seen = [];
        watched.forEach(function (w) {
          w.observer.disconnect();
          w.listeners.forEach(function (l) { w.body.removeEventListener(l[0], l[1], true); });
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

  /** The positions of the marker captions in a header row. */
  function markerColumns(captions) {
    var out = [];
    captions.forEach(function (c, i) { if (MARK_CAPTION.test(c.trim())) out.push(i); });
    return out;
  }

  /** Tab-separated text without its marker columns; null when there are none or the rows do not line up. */
  function stripText(text) {
    var lines = text.split(/(\r\n|\n|\r)/);   // odd entries are the line ends
    var header = lines[0].split('\t');
    var drop = markerColumns(header);
    if (!drop.length || drop.length === header.length) return null;
    for (var i = 0; i < lines.length; i += 2) {
      if (lines[i] === '') continue;
      var cells = lines[i].split('\t');
      if (cells.length !== header.length) return null;
      lines[i] = cells.filter(function (c, n) { return drop.indexOf(n) < 0; }).join('\t');
    }
    return { text: lines.join(''), drop: drop };
  }

  /**
   * The HTML version (what Excel takes) without the same columns; null when it
   * is not one plain table with those captions. It is parsed into a separate,
   * inert document: nothing in it runs or reaches the page.
   */
  function stripHtml(html, drop) {
    var parsed = new DOMParser().parseFromString(html, 'text/html');
    var tables = parsed.querySelectorAll('table');
    if (tables.length !== 1 || !tables[0].rows.length) return null;
    var rows = Array.prototype.slice.call(tables[0].rows);
    var size = rows[0].cells.length;
    var captions = Array.prototype.map.call(rows[0].cells, function (c) { return c.textContent; });
    if (markerColumns(captions).join() !== drop.join()) return null;
    if (tables[0].querySelector('[colspan], [rowspan], col')) return null;
    // BC ends its table with an empty row.
    rows = rows.filter(function (r) { return r.cells.length > 0; });
    if (!rows.every(function (r) { return r.cells.length === size; })) return null;
    rows.forEach(function (r) {
      for (var i = drop.length - 1; i >= 0; i--) r.deleteCell(drop[i]);
    });
    return parsed.documentElement.outerHTML;
  }

  /**
   * Takes the marker columns out of what BC just put on the clipboard. Any
   * other copy (a field's text, a list without markers, error details) has no
   * marker caption in its first line and is left exactly as it is, and so is
   * anything that does not parse as expected: both versions change or neither.
   */
  function stripCopy(data) {
    var text = data ? data.getData('text/plain') : '';
    if (!text || !/\$(CellStyle|RowStyle)/.test(text)) return;
    var plain = stripText(text);
    if (!plain) return;
    var html = data.getData('text/html');
    if (html) {
      html = stripHtml(html, plain.drop);
      if (html === null) return;
      data.setData('text/html', html);
    }
    data.setData('text/plain', plain.text);
  }

  BCBuddy.StyleMarks = {
    CSS_NAMES: CSS_NAMES,
    parse: parse,
    contrast: contrast,
    readableText: readableText,
    markerLayout: markerLayout,
    paintTable: paintTable,
    stripCopy: stripCopy,
    attach: attach,
    MIN_CONTRAST: MIN_CONTRAST
  };
})();
