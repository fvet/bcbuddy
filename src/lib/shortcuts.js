// Keyboard shortcuts
//
// `shortcuts.js` adds the BC Buddy icon (two people) to BC's top bar, which
// opens the browser's side panel (`src/sidepanel/`) on its start view; from
// there *Shortcuts for this page* shows the shortcuts for where the cursor is.
// It has no switch of its own: the icon is there while the Web client area or
// Help & feedback is on. BC Buddy no longer adds an entry to BC's own settings
// pane; the panel's gear opens the options page. Where the browser cannot open
// a side panel (an installed web app), the button opens a docked panel in the page instead.
//
// - **Side panel.** The button sends `bcb:toggle-side-panel`; the service
//   worker calls `chrome.sidePanel.open({ windowId })` at once, while the click
//   still counts as a user gesture, or tells the panel to close when one is
//   open in that window (the panel registers over a `bcb-sidepanel` port). The
//   panel follows the active tab: it opens a `bcb-shortcuts` port to the tab's
//   top frame, and `content.js` answers through `listen()` in `shortcuts.js`
//   with the sections. A
//   content script only accepts that port from our own extension pages. While
//   a panel listens: the page observer below, and one `focusin` listener on
//   BC's document that restarts a 300 ms timer; nothing is sent when the
//   sections did not change. The panel caps what arrives and puts it on the
//   page as text only. It closes itself when the tab it showed BC in moves to
//   another origin, and takes the tab's zoom (`tabs.getZoom`, `onZoomChange`;
//   no permission needed).
//
// - **Three views.** The panel opens on a start view (`home`) with an entry
//   per thing it does, each shown only while its switch is on: *Report a
//   problem* and *Feedback or a suggestion* open Help & feedback
//   (`sidepanel/help.js`) as type Bug or Improvement (both with a priority), and
//   *Shortcuts for this page* opens `shortcuts`. A back arrow in the header returns
//   to the start view. The service worker keeps the view each window's panel
//   shows: the icon in the top bar sends `bcb:toggle-side-panel`, which opens
//   `home` or closes an open panel whatever it shows; the browser shortcut
//   toggles `shortcuts`; the toolbar icon opens the panel through
//   `sidePanel.setPanelBehavior({ openPanelOnActionClick })`, set while Help &
//   feedback is on, because `sidePanel.open()` would come too late after
//   reading the settings. A panel that opens asks for its view when it
//   connects; without one it shows `home`. The icon is in the top bar while
//   the Web client area or Help & feedback is on. The panel follows the settings
//   page's look and its light or dark theme (`options/theme.js`). Only the
//   shortcuts view
//   closes the panel when the tab leaves BC. Help & feedback asks the tab's
//   top frame `bcb:support-context` (BC or not, tenant, environment,
//   company), keeps the report in `chrome.storage.session` per window, takes
//   screenshots with `tabs.captureVisibleTab` and injects
//   `src/support/support-overlay.js` for the area selection and the drawing
//   editor, whose result comes back through `scripting.executeScript`. The
//   overlay draws everything inside a closed shadow root it attaches from the
//   isolated world: the page shares the DOM, and a canvas in its own tree would
//   let its scripts read a screenshot (possibly of another tab) with
//   `toDataURL()`. A page stylesheet does not reach into that root, so the
//   panel reads `support-overlay.css` and hands it over as text
//   (`SupportOverlay.useStyle()`) instead of `scripting.insertCSS`. Esc in
//   the panel during an area selection calls `SupportOverlay.cancel()`; the
//   editor gets the original capture and the earlier drawings, so Clear all
//   goes back to the capture. The message box and the notes are
//   contenteditable with bold, italic and underline only: their content is
//   kept as a model of text runs with flags, rebuilt with `textContent`, and
//   written to the report's HTML escaped, with `b`, `i`, `u` and `br` as the
//   only tags; paste and drop insert plain text.
//
// - **Where.** BC online shows the client in `iframe.designer-client-frame`,
//   same origin, under the Microsoft 365 top bar. Icon and panel live in the top
//   window; the panel reads the client's document directly. The icon goes just
//   before the Settings gear (`#O365_MainLink_Settings_container`), so the bar reads
//   notifications, BC Buddy, gear, Help; when the gear is not a sibling of Help it
//   goes before `#O365_MainLink_Help_container`. It copies the classes of Help and
//   of the Help button, element by element. The shell decides from the window
//   width which buttons fit and when the rest go under **…**, without counting
//   ours, so in a narrower window the buttons ran over the user's name.
//   `fitIcon()` keeps the icon to spare room: a ResizeObserver on the row around
//   `#headerButtonRegion` and on `#O365_HeaderRightRegion` shows the icon,
//   measures, and hides it again when the buttons end past where the name
//   starts, all in one task so nothing paints in between. It does not work out
//   the free room beforehand: a narrow window drops the title but keeps its
//   box, so the free space is not in one place. Measure against the name's left
//   edge, never the row's own: the row itself spills past its container.
// - **What it lists.** *On this page* comes from the page itself: BC ends an
//   action's tooltip with its shortcut, `"... (F9)"`, and `tooltipKey()` takes
//   that, so it is right for the BC version, the language and any extension.
//   Only from the page on screen (`topView()`): BC keeps the pages you came
//   from rendered below it, in sibling `.spa-view` elements. Skipped: a
//   field's own buttons inside `.edit-container` (Copilot's Alt+I), greyed-out
//   actions (`aria-disabled="true"`), and a part's own action bar (inside
//   `.formhost-control`) unless the cursor is in that part. A closed submenu
//   is not in the DOM, so it is not listed. The rest comes from `SETS`: short,
//   hand-picked lists from Microsoft's *Keyboard Shortcuts* article, only
//   shortcuts BC has had for years, worded with Microsoft's own terms in each
//   language. Keep them short; the panel links to the article for the rest.
//   The test runner checks them against the article (see Tests); a
//   key the article spells differently (`Down` is *Down arrow* there) goes in
//   `SPELLING` in `tools/check-shortcut-docs.mjs`.
// - **Where the cursor is.** `context()` looks at the client's
//   `activeElement`: an editable grid, a view grid, a card, a date field (an
//   input with BC's `.icon-Date` button beside it). Without a cursor in a grid,
//   the page decides: a card form is a card, a list or worksheet form goes by
//   its own grid (a read-only worksheet such as Find entries is a list), and a
//   Role Center gets no area. Alt+N needs a New action, found by its icon
//   (`data-icon-name="Add"` in a card header, `icon-Plus` in a list's action
//   bar); Alt+F2 needs a form without `form-no-factboxes`. The cursor is read
//   when the panel opens and when the page changes, not as it moves.
// - **The panel.** It stays open until ×, Escape (with the focus in it) or the
//   icon closes it; a click in BC does not. It is docked at the right edge,
//   under BC's top bar, and does not move or drag. While it is open, an
//   observer on the direct children of each `.spa-container` notices BC
//   adding or removing a page, and the panel refills once the new top view
//   has a root form (up to 10 tries, 300 ms apart). A lookup is a view too
//   but never the top view, so it changes nothing. The icon button cancels
//   its own `mousedown`, because BC drops the field focus as soon as its
//   frame loses focus; the panel then takes the focus and gives it back on
//   close, unless the page changed meanwhile.
// - **Cost.** One observer on the top window's `body` (subtree) while the
//   icon is there: BC's grids live in the iframe's document, so the top window
//   changes rarely, and each change costs one `getElementById`. Everything
//   else exists only while the panel is open: the page scan, the drag
//   listeners on its own header, and the `childList` observer on each
//   `.spa-container`, never a subtree. No key listener in the page.
// - **Browser shortcut.** The manifest declares a `show-shortcuts` command
//   without a default key, so it never takes one from BC. Someone who sets a
//   key gets `chrome.commands.onCommand` in the service worker, which sends
//   `bcb:toggle-shortcuts` to the tab's top frame. Where no top bar has a
//   Help button for the icon, that key is the only way in.

/*
 * BC Buddy - the keyboard shortcuts that work where you are.
 *
 * BC Buddy's icon in BC's top bar (two people), just before the Settings gear (so:
 * notifications, BC Buddy, gear, Help; before Help when the gear is not there), opens a panel with three
 * kinds of shortcut:
 *
 *   - This page's own actions. BC writes an action's shortcut only at the end
 *     of its tooltip, "Finalize the document ... (F9)", so those are read from
 *     the page when the panel opens. That part is always right for the BC
 *     version, the language and the extensions in front of you. An action in
 *     a menu nobody opened yet is not in the page, so it is not listed.
 *   - A short list for where the cursor is: the lines of a journal or
 *     document, a list, a card, a date field.
 *   - A few that work anywhere.
 *
 * The built-in lists only hold shortcuts BC has had for years, taken from
 * Microsoft's "Keyboard Shortcuts" article; the panel links to that article
 * for everything else. Keep them short rather than complete.
 *
 * Where things live: BC online shows the client in an iframe
 * (iframe.designer-client-frame) under the Microsoft 365 top bar, both on the
 * same origin. Icon and panel belong to the top window; the actions and the
 * cursor are read from the client's document. On-prem has no Microsoft 365
 * top bar: the icon goes before the Settings button in BC's own top bar
 * (#product-menu-bar, after the product name), and the fit check measures
 * against that name. Without either bar there is no icon, and the panel
 * (opened with the browser shortcut, see background.js) reads the page itself.
 *
 * Cost: one observer on the top window's body (subtree) while the icon is
 * wanted. BC's grids live in the iframe's document, so the top window only
 * changes when the shell opens a pane or redraws its bar; each change costs
 * one getElementById. A ResizeObserver on the top bar's row (three or four
 * boxes) hides the icon where the bar has no room for it; it fires only when
 * the window or the shell's buttons change size. Everything else runs when
 * the panel opens, and again
 * when BC swaps the page under an open panel: while it is open, an observer
 * on the direct children of each .spa-container (no subtree) notices that.
 */
(function (root) {
  'use strict';
  var BCBuddy = root.BCBuddy || (root.BCBuddy = {});

  /** A real click on a control the page has not dressed up (match.js); true where that check is missing. */
  function intact(control) {
    return typeof BCBuddy.clickTargetIntact !== 'function' || BCBuddy.clickTargetIntact(control);
  }

  var ICON_ID = 'bcb-keys_container';
  var PANEL_ID = 'bcb-keys';
  var HELP_ID = 'O365_MainLink_Help_container';
  var GEAR_ID = 'O365_MainLink_Settings_container';
  // On-prem has no Microsoft 365 top bar. BC's own bar (product-menu-bar) holds
  // the product name first, then plain buttons: Help is one of them.
  var BAR_ID = 'product-menu-bar';
  // The name and avatar, to the right of the buttons.
  var RIGHT_ID = 'O365_HeaderRightRegion';
  var CLIENT_FRAME = 'iframe.designer-client-frame';
  var CONTAINER_SEL = '.spa-container';
  var VIEW_SEL = '.spa-container > .spa-view:not(.spa-lookup)';
  var FIELD_SEL = '.edit-container, .ms-nav-edit-control-container';
  // A part (subpage) on a page, such as the lines of an order.
  var PART_SEL = '.formhost-control';
  var FACTBOX_SEL = '.ms-nav-layout-factbox-content-area';
  // The New action, by its icon, so in any language: the + in a card's header
  // and the New button in a list's action bar.
  var NEW_SEL = 'button i[data-icon-name="Add"], button.ms-Button--command i.icon-Plus';
  // After BC swaps the page: how long to wait for it to render, and how often
  // to look again before giving up.
  var REFRESH_MS = 300;
  var REFRESH_TRIES = 10;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  // One link, to Microsoft's full article. Without a locale in the path,
  // Learn opens it in the reader's language.
  var DOCS = [
    ['scDocsAll', 'https://learn.microsoft.com/dynamics365/business-central/keyboard-shortcuts']
  ];

  // [heading, [[keys, description], ...]]. In keys, " / " separates
  // alternatives and ", " a sequence; see keyParts().
  var SETS = {
    lines: ['scLines', [
      ['F8', 'scCopyAbove'],
      ['Ctrl+Insert', 'scNewLine'],
      ['Ctrl+Delete', 'scDeleteLine'],
      ['Alt+Down', 'scOpenList']
    ]],
    list: ['scList', [
      ['F3', 'scSearch'],
      ['Alt+F3', 'scFilterValue'],
      ['Shift+F3', 'scFilterPane'],
      ['Ctrl+Shift+Alt+F3', 'scResetFilters'],
      ['Alt+F7', 'scSort'],
      ['Ctrl+A, Ctrl+C', 'scCopyRows'],
      ['Ctrl+Home / Ctrl+End', 'scFirstLast']
    ]],
    card: ['scCard', [
      ['F6 / Shift+F6', 'scFastTabs'],
      ['Alt+F6', 'scFoldFastTab'],
      ['Ctrl+Down / Ctrl+Up', 'scNextRecord'],
      ['Ctrl+Enter', 'scSaveClose'],
      ['Alt+Shift+W', 'scNewWindow']
    ]],
    date: ['scDate', [
      ['t', 'scToday'],
      ['w', 'scWorkDate'],
      ['Alt+Down', 'scCalendar']
    ]],
    // 'new': only on a page with a New action; 'factbox': only on a page
    // with a FactBox pane. Find entries and a Role Center have neither.
    anywhere: ['scAnywhere', [
      ['Alt+Q', 'scTellMe'],
      ['Alt+N', 'scNew', 'new'],
      ['Ctrl+O', 'scCompany'],
      ['Alt+F2', 'scFactBox', 'factbox'],
      ['F5', 'scRefresh'],
      ['Alt', 'scKeyTips']
    ]]
  };

  // The shortcut at the end of a tooltip: "(F9)", "(Ctrl+F11)", also with a
  // translated modifier ("Strg+F9"). Something in brackets without a + or an
  // F-key, such as "Balance (LCY)", is not one.
  var TOOLTIP_KEY = /\(([^()\s]{1,30})\)\s*$/;

  function isKey(text) {
    return /^F\d{1,2}$/.test(text) || /^[^+]+(\+[^+]+)+$/.test(text);
  }

  /** The shortcut a tooltip ends with, or ''. */
  function tooltipKey(title) {
    var m = TOOLTIP_KEY.exec(title || '');
    return m && isKey(m[1]) ? m[1] : '';
  }

  /**
   * "Ctrl+A, Ctrl+C / F3" -> [[["Ctrl", "A"], ["Ctrl", "C"]], [["F3"]]]:
   * alternatives, each a sequence of key combinations.
   */
  function keyParts(keys) {
    return keys.split(' / ').map(function (alt) {
      return alt.split(', ').map(function (combo) { return combo.split('+'); });
    });
  }

  /**
   * The keys of one shortcut as lines of at most KEYS_PER_LINE keys each, so
   * a long combination wraps instead of widening the column. An alternative
   * (" / ") always starts a new line, its "/" staying behind. `make(tag,
   * className, text)` builds each node, so the page and the side panel share
   * the split. Returns an array of span.keyline elements, one per line.
   */
  var KEYS_PER_LINE = 2;
  function keyLines(keys, make) {
    var lines = [];
    var line = null;
    var shown = 0;
    function put(node, isKey) {
      if (!line || (isKey && shown === KEYS_PER_LINE)) {
        line = make('span', 'keyline', '');
        lines.push(line);
        shown = 0;
      }
      if (isKey) shown++;
      line.appendChild(node);
    }
    keyParts(keys).forEach(function (alt, a) {
      if (a) {
        put(make('span', 'glue', '/'), false);
        line = null;
      }
      alt.forEach(function (combo, c) {
        if (c) put(make('span', 'glue', ','), false);
        combo.forEach(function (key, k) {
          if (k) put(make('span', 'glue', '+'), false);
          put(make('kbd', '', key), true);
        });
      });
    });
    return lines;
  }

  /** BC's client document: the iframe's on BC online, else this one. */
  function clientDoc(doc) {
    var frame = doc.querySelector(CLIENT_FRAME);
    try {
      return (frame && frame.contentDocument) || doc;
    } catch (e) {
      return doc;
    }
  }

  /**
   * The page on screen. BC keeps the pages you came from in the DOM, each in
   * its own .spa-view under a .spa-container, still rendered but marked
   * spa-not-top-most and inert; a lookup is a view too, and is skipped. The
   * whole document when there are no views.
   */
  function topView(doc) {
    var views = doc.querySelectorAll(VIEW_SEL);
    for (var i = views.length - 1; i >= 0; i--) {
      var view = views[i];
      if (!view.classList.contains('spa-not-top-most') && !view.hasAttribute('inert')) return view;
    }
    return views.length ? views[views.length - 1] : doc;
  }

  /**
   * This page's actions with a shortcut, as [{ keys, name }], each
   * shortcut once. Only what is rendered: a hidden copy has no width. A
   * part's actions only with focus, the cursor's element, in that part.
   */
  function pageActions(doc, focus) {
    var found = [];
    var seen = {};
    var nodes = doc.querySelectorAll('[title]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var keys = tooltipKey(el.getAttribute('title'));
      if (!keys || seen[keys]) continue;
      // Only actions: a field's own buttons, such as Copilot's suggestion
      // icon (Alt+I), sit in its edit container and only work from there.
      if (el.closest(FIELD_SEL)) continue;
      // Greyed out, such as New Line before a row is picked: nothing to press.
      if (el.getAttribute('aria-disabled') === 'true') continue;
      // A part's own action bar, such as History on a contact card, only
      // works with the cursor in that part.
      var part = el.closest(PART_SEL);
      if (part && !(focus && part.contains(focus))) continue;
      var name = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
      // Some actions carry the key in their name too: "Suggest a value (Alt+I)".
      var tail = ' (' + keys + ')';
      if (name.slice(-tail.length) === tail) name = name.slice(0, -tail.length);
      if (!name || !el.offsetWidth) continue;
      seen[keys] = true;
      found.push({ keys: keys, name: name });
    }
    return found;
  }

  /**
   * Where the cursor is: { area: 'lines' | 'list' | 'card' | null, date,
   * newRecord, factBox }. Without a cursor in a grid, the page decides: a card
   * is a card; a list or worksheet goes by its own grid, so a read-only one
   * such as Find entries is a list, not lines; a Role Center gets no area.
   * newRecord: the page has a New action. factBox: it has a FactBox pane.
   */
  function context(doc) {
    var active = doc.activeElement;
    var inPage = active && active !== doc.body && active.closest;
    var grid = inPage ? active.closest('table.ms-nav-grid') : null;
    var view = topView(doc);
    var forms = view.querySelectorAll('form.ms-nav-root-form');
    var form = (inPage && active.closest('form.ms-nav-root-form')) || forms[forms.length - 1] || null;
    // A date field's input has BC's date picker button right beside it.
    var date = !!(inPage && active.tagName === 'INPUT' && active.parentElement &&
      active.parentElement.querySelector(':scope > .icon-Date'));
    var area = null;
    if (grid) area = grid.classList.contains('ms-nav-grid-edit') ? 'lines' : 'list';
    else if (form && form.classList.contains('ms-nav-cardform')) area = 'card';
    else if (form && (form.classList.contains('ms-nav-worksheetform') || form.classList.contains('ms-nav-listform'))) {
      var own = pageGrid(form);
      if (own) area = own.classList.contains('ms-nav-grid-edit') ? 'lines' : 'list';
      else if (form.classList.contains('ms-nav-listform')) area = 'list';
    }
    return {
      area: area,
      date: date,
      newRecord: !!(area && view.querySelector(NEW_SEL)),
      factBox: !!(area && form && !form.classList.contains('form-no-factboxes'))
    };
  }

  /** The page's own grid: the first one that is not in a FactBox. */
  function pageGrid(form) {
    var grids = form.querySelectorAll('table.ms-nav-grid-data-table');
    for (var i = 0; i < grids.length; i++) {
      if (!grids[i].closest(FACTBOX_SEL)) return grids[i];
    }
    return null;
  }

  /**
   * The sections to show, in order: [{ title, rows: [[keys, text]], note }].
   * Only the page's own section has a note: what it cannot list.
   */
  function sections(actions, ctx, t) {
    function set(key) {
      var s = SETS[key];
      var rows = s[1].filter(function (r) {
        return !r[2] || (r[2] === 'new' ? ctx.newRecord : ctx.factBox);
      });
      return { title: t(s[0]), rows: rows.map(function (r) { return [r[0], t(r[1])]; }) };
    }
    var out = [];
    if (actions.length) {
      out.push({
        title: t('scPage'),
        rows: actions.map(function (a) { return [a.keys, a.name]; }),
        note: t('scNotListed')
      });
    }
    if (ctx.date) out.push(set('date'));
    if (ctx.area) out.push(set(ctx.area));
    out.push(set('anywhere'));
    return out;
  }

  /* ---------------------------------------------------------------- panel */

  function el(doc, tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function renderKeys(doc, keys) {
    var dt = el(doc, 'dt');
    keyLines(keys, function (tag, className, text) {
      return el(doc, tag, className, text);
    }).forEach(function (line) { dt.appendChild(line); });
    return dt;
  }

  /**
   * BC's own look for the panel, light or dark, read from the page background
   * BC draws behind its panes: once per open, not per row. A transparent or
   * unreadable background counts as light, BC's default.
   */
  function bcTheme(client) {
    try {
      var css = client.defaultView.getComputedStyle(client.body).backgroundColor;
      var m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(css);
      if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return 'light';
      var luma = 0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3];
      return luma < 128 ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  /** The panel's element, not yet in the page. All text goes in as text. */
  function buildPanel(doc, list, t, theme, onSettings, onCollapse) {
    var panel = el(doc, 'div');
    panel.id = PANEL_ID;
    // The look shared with the browser's side panel (src/shared/keys-look.css),
    // in BC's own light or dark, not the browser's.
    panel.className = 'keys-look';
    panel.setAttribute('data-theme', theme);
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', t('scTitle'));
    panel.tabIndex = -1;
    panel.appendChild(buildHead(doc, t, onSettings, onCollapse));
    // Shown alone when the panel is collapsed: BC Buddy's icon, to open it again.
    if (onCollapse) {
      var strip = el(doc, 'button', 'icon-button bcb-keys__strip');
      strip.type = 'button';
      strip.title = t('scExpand');
      strip.setAttribute('aria-label', t('scExpand'));
      strip.appendChild(peopleSvg(doc));
      strip.addEventListener('click', function (event) {
        if (event.isTrusted) onCollapse();
      });
      panel.appendChild(strip);
    }
    fillPanel(panel, list, t);
    return panel;
  }

  // The gear of the browser's side panel (sidepanel.html), drawn the same way.
  var GEAR = [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'
  ];
  function gearSvg(doc) {
    var svg = doc.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 24 24'], ['width', '18'], ['height', '18'], ['aria-hidden', 'true'], ['fill', 'none'],
      ['stroke', 'currentColor'], ['stroke-width', '1.5'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]
      .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    GEAR.forEach(function (d) {
      var path = doc.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  function closeSvg(doc) {
    var svg = doc.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 16 16'], ['width', '16'], ['height', '16'], ['aria-hidden', 'true'], ['fill', 'none'],
      ['stroke', 'currentColor'], ['stroke-width', '1.5'], ['stroke-linecap', 'round']]
      .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    var path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M3.5 3.5l9 9M12.5 3.5l-9 9');
    svg.appendChild(path);
    return svg;
  }

  // The collapse control: a box with an arrow, as BC's own pane buttons.
  function collapseSvg(doc) {
    var svg = doc.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 16 16'], ['width', '16'], ['height', '16'], ['aria-hidden', 'true'], ['fill', 'none'],
      ['stroke', 'currentColor'], ['stroke-width', '1.3'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]
      .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    ['M2.5 2.5h11v11h-11z', 'M7 8h5.5M10 5.5 12.5 8 10 10.5'].forEach(function (d) {
      var path = doc.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  function buildHead(doc, t, onSettings, onCollapse) {
    var head = el(doc, 'div', 'head bcb-keys__head');
    head.appendChild(el(doc, 'h2', '', t('scTitle')));
    if (onCollapse) {
      var fold = el(doc, 'button', 'icon-button bcb-keys__collapse');
      fold.type = 'button';
      fold.title = t('scCollapse');
      fold.setAttribute('aria-label', t('scCollapse'));
      fold.appendChild(collapseSvg(doc));
      fold.addEventListener('click', function (event) {
        if (event.isTrusted) onCollapse();
      });
      head.appendChild(fold);
    }
    if (onSettings) {
      // Opens BC Buddy's settings, as the side panel's gear does. Real clicks only.
      var gear = el(doc, 'button', 'icon-button bcb-keys__gear');
      gear.type = 'button';
      gear.title = t('gearMenuSettings');
      gear.setAttribute('aria-label', t('gearMenuSettings'));
      gear.appendChild(gearSvg(doc));
      gear.addEventListener('click', function (event) {
        if (event.isTrusted && intact(gear)) onSettings();
      });
      head.appendChild(gear);
    }
    // An X drawn at 16 px, as BC's own pane close buttons (a text × is too small).
    var close = el(doc, 'button', 'icon-button bcb-keys__close');
    close.appendChild(closeSvg(doc));
    close.type = 'button';
    close.title = t('scClose');
    close.setAttribute('aria-label', t('scClose'));
    head.appendChild(close);
    return head;
  }

  /** Everything under the header, in place of what was there. */
  function fillPanel(panel, list, t) {
    var doc = panel.ownerDocument;
    var head = panel.firstElementChild;
    Array.prototype.slice.call(panel.children).forEach(function (node) {
      if (node !== head && !node.classList.contains('bcb-keys__strip')) panel.removeChild(node);
    });

    var main = el(doc, 'main');
    list.forEach(function (section) {
      var card = el(doc, 'section', 'card');
      var heading = el(doc, 'h2', '', section.title);
      // A (?) that shows the note on hover or keyboard focus (content.css).
      if (section.note) {
        var info = el(doc, 'span', 'bcb-keys__info', '?');
        info.tabIndex = 0;
        info.setAttribute('role', 'img');
        info.setAttribute('aria-label', section.note);
        info.setAttribute('data-tip', section.note);
        heading.appendChild(info);
      }
      card.appendChild(heading);
      var dl = el(doc, 'dl');
      section.rows.forEach(function (row) {
        dl.appendChild(renderKeys(doc, row[0]));
        dl.appendChild(el(doc, 'dd', '', row[1]));
      });
      card.appendChild(dl);
      main.appendChild(card);
    });
    panel.appendChild(main);

    var foot = el(doc, 'div', 'bcb-keys__foot');
    var links = el(doc, 'p');
    DOCS.forEach(function (doc_, i) {
      if (i) links.appendChild(el(doc, 'span', 'bcb-keys__sep', ' · '));
      var a = el(doc, 'a', '', t(doc_[0]));
      a.href = doc_[1];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      links.appendChild(a);
    });
    foot.appendChild(links);
    panel.appendChild(foot);
  }

  /* ----------------------------------------------------------------- icon */

  /**
   * Two people, a buddy next to you: the button opens help, feedback and the
   * shortcuts, so it gets a neutral glyph rather than one that means only
   * one of them. Outlined in currentColor like the shell's own icons, which
   * take the top bar's text colour and follow the theme.
   */
  var PEOPLE = [
    ['circle', { cx: '6', cy: '5', r: '2.5' }],
    ['path', { d: 'M1.5 14c0-2.6 2-4.6 4.5-4.6s4.5 2 4.5 4.6' }],
    ['path', { d: 'M10.2 2.6a2.2 2.2 0 1 1 .6 4.3' }],
    ['path', { d: 'M12 9.6c1.5.5 2.5 2.2 2.5 4.4' }]
  ];

  function peopleSvg(doc) {
    var svg = doc.createElementNS(SVG_NS, 'svg');
    [['viewBox', '0 0 16 16'], ['width', '16'], ['height', '16'], ['fill', 'none'],
      ['stroke', 'currentColor'], ['stroke-width', '1.2'], ['stroke-linecap', 'round'],
      ['aria-hidden', 'true']].forEach(function (a) { svg.setAttribute(a[0], a[1]); });
    PEOPLE.forEach(function (shape) {
      var el = doc.createElementNS(SVG_NS, shape[0]);
      Object.keys(shape[1]).forEach(function (name) { el.setAttribute(name, shape[1][name]); });
      svg.appendChild(el);
    });
    return svg;
  }

  /** On-prem: the Help button in BC's own top bar, or null. */
  function onPremHelp(doc) {
    var bar = doc.getElementById(BAR_ID);
    return bar ? bar.querySelector('button.system-help') : null;
  }

  /** On-prem: the Settings button just before Help, or null. */
  function onPremGear(help) {
    var gear = help.tagName === 'BUTTON' ? help.previousElementSibling : null;
    return gear && gear.matches('button.settings') ? gear : null;
  }

  /**
   * Our button, shaped like the Help button next to it: the shell's class
   * names are hashed and change between releases, so they are copied from
   * Help, element by element, rather than written down. Null when Help does
   * not have the shape we know.
   */
  function buildIcon(doc, help, label, onClick) {
    // On-prem the Help button is the button itself, directly in BC's bar; the
    // icon then gets a span of its own, as a plain box, so it has an id.
    var direct = help.tagName === 'BUTTON';
    var model = direct ? help : help.querySelector('button');
    if (!model || (!direct && !help.firstElementChild)) return null;
    var box = direct ? doc.createElement('span') : help.cloneNode(false);
    box.id = ICON_ID;
    var inner = (direct || help.firstElementChild === model) ? null : help.firstElementChild.cloneNode(false);
    if (inner) inner.removeAttribute('id');
    var button = doc.createElement('button');
    button.type = 'button';
    button.className = model.className;
    // Not Help's own class: the bar's Help is found by it, and must stay the only one.
    if (direct) button.classList.remove('system-help');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    var wrap = model.firstElementChild ? model.firstElementChild.cloneNode(false) : doc.createElement('div');
    wrap.removeAttribute('id');
    wrap.appendChild(peopleSvg(doc));
    button.appendChild(wrap);
    // Pressing a button moves the focus to it, and once BC's frame loses the
    // focus BC lets go of the field the cursor was in. Keeping the focus where
    // it is lets the panel see that field; the panel takes the focus itself
    // once it has looked, and hands it back when it closes.
    button.addEventListener('mousedown', function (event) { event.preventDefault(); });
    // A click the page made up (isTrusted false) is ignored.
    button.addEventListener('click', function (event) {
      if (event.isTrusted && intact(button)) onClick();
    });
    (inner || box).appendChild(button);
    if (inner) box.appendChild(inner);
    return box;
  }

  /**
   * Whether the buttons in the shell's top bar end before the name and avatar
   * (#O365_HeaderRightRegion). The row they sit in can itself spill past that,
   * so its own edge says nothing. Reads layout only. True when the bar is not
   * shaped as we know, so the icon stays.
   */
  function iconFits(icon) {
    var buttons = icon.parentNode;
    // On-prem the icon sits in BC's bar itself, after the product name, which
    // the buttons must not run into.
    if (buttons && buttons.id === BAR_ID) {
      var name = buttons.firstElementChild;
      return !name || icon.getBoundingClientRect().left >= name.getBoundingClientRect().right - 0.5;
    }
    var row = buttons && buttons.parentNode;
    if (!row) return true;
    var right = icon.ownerDocument.getElementById(RIGHT_ID);
    var limit = right ? right.getBoundingClientRect().left : row.getBoundingClientRect().right;
    return buttons.getBoundingClientRect().right <= limit + 0.5;
  }

  /**
   * Shows the icon when the bar has room for it, hides it when not. The shell
   * decides from the window width which buttons fit, without counting ours,
   * and the room is not always in the same box (a narrow window drops the
   * title but keeps its space), so it is not worked out: the icon is shown,
   * measured and, where the buttons now pass the name, hidden again. All in
   * one task, so nothing is painted in between.
   */
  function fitIcon(icon) {
    if (!icon.isConnected) return;
    icon.style.display = '';
    if (!iconFits(icon)) icon.style.display = 'none';
  }

  /**
   * Calls onChange when BC adds or removes a page: an observer on the direct
   * children of each .spa-container, never a subtree, so typing and
   * scrolling in a grid never reach it.
   */
  function watchPages(client, onChange) {
    var Observer = (client.defaultView || root).MutationObserver;
    var observer = new Observer(onChange);
    var containers = client.querySelectorAll(CONTAINER_SEL);
    for (var i = 0; i < containers.length; i++) observer.observe(containers[i], { childList: true });
    return observer;
  }

  /* --------------------------------------------------------------- attach */

  /**
   * Starts the shortcuts in this (top) document. options.t looks up a string,
   * options.icon says whether to add the icon to BC's top bar, options.onIcon
   * what a click on it does instead of toggling the panel. Returns
   * { toggle, isOpen, listen, detach }.
   */
  function attach(doc, options) {
    var t = options.t;
    var win = doc.defaultView;
    var open = null;
    var detached = false;
    var observer = null;
    // Keeps the icon out of the way when the bar is full; see watchFit().
    var fit = null;

    if (options.icon) {
      observer = new win.MutationObserver(insertIcon);
      if (doc.body) startIcon();
      else doc.addEventListener('DOMContentLoaded', startIcon, { once: true });
    }

    function startIcon() {
      if (detached || !doc.body) return;
      observer.observe(doc.body, { childList: true, subtree: true });
      insertIcon();
    }

    function insertIcon() {
      if (detached || doc.getElementById(ICON_ID)) return;
      var help = doc.getElementById(HELP_ID) || onPremHelp(doc);
      if (!help || !help.parentNode) return;
      var icon = buildIcon(doc, help, t(options.iconLabel || 'scIconLabel'), options.onIcon || toggle);
      if (!icon) return;
      // Just before the Settings gear when it sits next to Help, else before Help.
      var gear = doc.getElementById(GEAR_ID) || onPremGear(help);
      help.parentNode.insertBefore(icon, gear && gear.parentNode === help.parentNode ? gear : help);
      watchFit(icon);
    }

    // See fitIcon(): re-checked when the bar changes size, never otherwise.
    function watchFit(icon) {
      if (fit) fit.disconnect();
      fit = null;
      var row = icon.parentNode.id === BAR_ID ? icon.parentNode : icon.parentNode.parentNode;
      if (!row || !win.ResizeObserver) return;
      // Resizes only: the window, the shell showing or hiding a button, the
      // title changing. Three or four boxes, never the grid.
      fit = new win.ResizeObserver(function () { fitIcon(icon); });
      for (var i = 0; i < row.children.length; i++) fit.observe(row.children[i]);
      fit.observe(row);
      var right = doc.getElementById(RIGHT_ID);
      if (right) fit.observe(right);
      fitIcon(icon);
    }

    function setExpanded(value) {
      var button = doc.querySelector('#' + ICON_ID + ' button');
      if (button) button.setAttribute('aria-expanded', value ? 'true' : 'false');
    }

    // Folded to a strip with BC Buddy's icon, and back. It is remembered for as
    // long as this tab lives, so the panel opens as it was left.
    var collapsed = false;
    function toggleCollapsed() {
      collapsed = !collapsed;
      var root = doc.documentElement;
      if (collapsed) root.setAttribute('data-bcb-keys-collapsed', '');
      else root.removeAttribute('data-bcb-keys-collapsed');
      if (open) open.panel.classList.toggle('bcb-keys--collapsed', collapsed);
      if (open && !collapsed) open.panel.focus();
    }

    function show() {
      var client = clientDoc(doc);
      // Read the cursor before the panel takes the focus.
      var returnTo = client.activeElement;
      var view = topView(client);
      var actions = pageActions(view, client.activeElement);
      var panel = buildPanel(doc, sections(actions, context(client), t), t, bcTheme(client),
        options.onSettings, toggleCollapsed);
      if (collapsed) panel.classList.add('bcb-keys--collapsed');

      var header = doc.getElementById('O365_NavHeader');
      // Docked under BC's top bar, from the top of the page to the bottom of
      // the window, at the right edge (content.css, #bcb-keys).
      var top = header ? Math.round(header.getBoundingClientRect().bottom) : 0;
      panel.style.top = top + 'px';
      doc.body.appendChild(panel);
      // BC's client frame makes room for the panel (content.css).
      doc.documentElement.setAttribute('data-bcb-keys-open', '');
      if (collapsed) doc.documentElement.setAttribute('data-bcb-keys-collapsed', '');

      function onKey(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        hide(true);
      }
      // A press outside the panel leaves it open, so people can work in BC
      // with it beside them; only ×, Escape or the icon closes it.
      panel.addEventListener('keydown', onKey);
      panel.querySelector('.bcb-keys__close').addEventListener('click', function () { hide(true); });

      open = {
        panel: panel,
        client: client,
        view: view,
        returnTo: returnTo,
        pages: watchPages(client, pagesChanged),
        timer: 0
      };
      setExpanded(true);
      panel.focus();
    }

    // BC opened or closed a page while the panel is open: once the page on
    // screen is another one and has rendered, show its shortcuts instead. A
    // lookup opening or closing leaves the page as it is, so nothing changes.
    function pagesChanged() {
      if (!open) return;
      win.clearTimeout(open.timer);
      var tries = 0;
      (function later() {
        open.timer = win.setTimeout(function () {
          if (!open) return;
          var view = topView(open.client);
          if (view !== open.view && view.querySelector('form.ms-nav-root-form')) render(view);
          else if (++tries < REFRESH_TRIES) later();
        }, REFRESH_MS);
      })();
    }

    // The open panel, filled for another page. The focus stays where it is.
    function render(view) {
      var actions = pageActions(view, open.client.activeElement);
      fillPanel(open.panel, sections(actions, context(open.client), t), t);
      open.view = view;
      // The field the cursor was in belongs to the page that went away.
      open.returnTo = null;
    }

    function hide(restoreFocus) {
      if (!open) return;
      var was = open;
      open = null;
      was.pages.disconnect();
      win.clearTimeout(was.timer);
      was.panel.remove();
      doc.documentElement.removeAttribute('data-bcb-keys-open');
      doc.documentElement.removeAttribute('data-bcb-keys-collapsed');
      setExpanded(false);
      // Back to where the cursor was, so typing goes on there.
      if (restoreFocus && was.returnTo && was.returnTo.isConnected && was.returnTo.focus) {
        try { was.returnTo.focus(); } catch (e) { /* gone or not focusable */ }
      }
    }

    function toggle() {
      if (detached) return;
      if (open) hide(true);
      else show();
    }

    /**
     * Feeds the browser's side panel (src/sidepanel/): calls send(sections)
     * now and again whenever they change, until the returned function is
     * called. What runs while someone listens: the same page observer the
     * panel uses (childList on each .spa-container, no subtree), and one
     * focusin listener on BC's document that only restarts a timer; the
     * page is read REFRESH_MS after the cursor stops moving, and nothing is
     * sent when the result is the same.
     */
    function listen(send) {
      var client = clientDoc(doc);
      var cwin = client.defaultView || win;
      var view = null;
      var last = '';
      var timer = 0;
      var stopped = false;

      function push() {
        if (stopped || detached) return;
        view = topView(client);
        var list = sections(pageActions(view, client.activeElement), context(client), t);
        var json = JSON.stringify(list);
        if (json === last) return;
        last = json;
        send(list);
      }
      function soon() {
        win.clearTimeout(timer);
        timer = win.setTimeout(push, REFRESH_MS);
      }
      // Like pagesChanged(): wait for the new page to render.
      function pageSwap() {
        win.clearTimeout(timer);
        var tries = 0;
        (function later() {
          timer = win.setTimeout(function () {
            if (stopped) return;
            var now = topView(client);
            if (now !== view && now.querySelector('form.ms-nav-root-form')) push();
            else if (++tries < REFRESH_TRIES) later();
          }, REFRESH_MS);
        })();
      }

      var pages = watchPages(client, pageSwap);
      cwin.addEventListener('focusin', soon, true);
      push();
      return function stop() {
        stopped = true;
        win.clearTimeout(timer);
        pages.disconnect();
        cwin.removeEventListener('focusin', soon, true);
      };
    }

    function detach() {
      detached = true;
      hide(false);
      if (observer) observer.disconnect();
      if (fit) fit.disconnect();
      var icon = doc.getElementById(ICON_ID);
      if (icon) icon.remove();
    }

    return {
      toggle: toggle,
      isOpen: function () { return !!open; },
      listen: listen,
      detach: detach
    };
  }

  BCBuddy.Shortcuts = {
    ICON_ID: ICON_ID,
    PANEL_ID: PANEL_ID,
    SETS: SETS,
    DOCS: DOCS,
    tooltipKey: tooltipKey,
    keyParts: keyParts,
    keyLines: keyLines,
    iconFits: iconFits,
    fitIcon: fitIcon,
    pageActions: pageActions,
    context: context,
    sections: sections,
    attach: attach,
    // The options page draws the same two people on Help & feedback.
    peopleSvg: peopleSvg
  };
})(typeof self !== 'undefined' ? self : this);
