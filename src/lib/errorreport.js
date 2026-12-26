/*
 * BC Buddy - "Report a problem" in Business Central's error dialog and in the
 * popup of a field with an error.
 *
 * An error dialog (div.spa-dialog in a div.spa-container) has a Share details
 * menu whose first entry, Copy error details, puts everything a helpdesk needs
 * on the clipboard: the message, the session and activity ids, the time and
 * the AL call stack. That text is never in the DOM; it only exists when BC
 * copies it. So we add a link on the Share details row, and one real click on
 * it does what the user would otherwise do by hand:
 *
 *   1. the service worker takes a screenshot of the tab (the dialog is in it),
 *   2. we open Share details and click Copy error details from script,
 *   3. a copy listener reads what BC puts on the clipboard,
 *   4. the report in the side panel opens with the screenshot and the text.
 *
 * Chrome only lets a script copy within a few seconds of a real click in the
 * page, which is why the link is in the page and not in the side panel. The
 * clipboard is overwritten: it is BC's own copy.
 *
 * A field's error popup (div.ms-nav-customtooltip, also a child of the
 * .spa-container) has the same Share details menu, inside the popup. It gets the
 * same link, on the left of the popup's row of buttons.
 *
 * Cost: one childList observer per .spa-container, as the dropdown sizer has.
 * A new dialog gets a short-lived observer on itself (a dozen elements, for a
 * few seconds) until its Share details button is there. A field popup is
 * watched the same way, for as long as BC keeps it, in case BC redraws it.
 * Nothing runs per row, scroll or keystroke.
 *
 * The text read from the clipboard is data from the page: it is capped here
 * and everywhere it goes after, and only ever shown with textContent.
 */
(function (root) {
  'use strict';
  var BCBuddy = root.BCBuddy || (root.BCBuddy = {});

  var CONTAINER_CLASS = 'spa-container';
  var DIALOG_CLASS = 'spa-dialog';
  // The message in the dialog, and the row BC puts Share details on.
  var CAPTION_SEL = '.error-dialog-caption';
  var SHARE_SEL = '.error-dialog-troubleshoot-container button.fui-MenuButton';
  var PROVIDER_SEL = '.fui-FluentProvider';
  // The menu BC opens for Share details is drawn outside the dialog.
  var ITEM_SEL = '.fui-MenuPopover [role="menuitem"]';
  // Share via Teams and Ask Copilot are not what we want to click.
  var NOT_COPY_RE = /teams|copilot/i;
  // The popup of a field with an error, its message and its row of buttons.
  var TIP_CLASS = 'ms-nav-customtooltip';
  var TIP_CAPTION_SEL = '.ms-cui-validationerror-tooltip .ms-cui-tooltip-description';
  var TIP_ROW_SEL = '.ms-cui-validationerror-tooltip .ms-nav-validationerror-browsersideactions-container';

  var LINK_CLASS = 'bcb-error-link';
  // On the popup's row of buttons, which then spans the popup.
  var ROW_CLASS = 'bcb-error-row';
  var MARK = 'data-bcb-error-link';
  // On <html> while we copy: content.css hides BC's menu so it does not flash.
  var CAPTURING = 'data-bcb-capturing';

  var MAX_MESSAGE = 1000;
  var MAX_DETAILS = 12000;
  // How long to wait for BC's menu, and for its copy.
  var MENU_WAIT_MS = 1500;
  var COPY_WAIT_MS = 1000;
  // A dialog that never gets a Share details button stops being watched.
  var PLACE_WAIT_MS = 5000;

  /** A text from the page, as it goes into the report: capped, no control characters. */
  function clean(value, max) {
    if (typeof value !== 'string') return '';
    return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
  }

  // Business Central as an installed app. Such a window has no side panel, so
  // there the link would lead nowhere. Full screen is not in the list: an
  // ordinary tab reports that too.
  var APP_WINDOW_QUERY = '(display-mode: standalone), (display-mode: minimal-ui), ' +
    '(display-mode: window-controls-overlay)';

  /** The page is in an installed app's window. */
  function isAppWindow(win) {
    return !!(win && win.matchMedia && win.matchMedia(APP_WINDOW_QUERY).matches);
  }

  /** The dialog is an error dialog with a Share details menu. */
  function isErrorDialog(node) {
    return node.nodeType === 1 && node.classList.contains(DIALOG_CLASS) &&
      !!node.querySelector(CAPTION_SEL) && !!node.querySelector(SHARE_SEL);
  }

  /** The Share details button of a field's error popup, or null. */
  function tipShare(node) {
    if (node.nodeType !== 1 || !node.classList.contains(TIP_CLASS)) return null;
    var row = node.querySelector(TIP_ROW_SEL);
    return row ? row.querySelector('button.fui-MenuButton') : null;
  }

  /** The entry that copies: the first one that is not Teams or Copilot. */
  function pickCopyItem(items) {
    for (var i = 0; i < items.length; i++) {
      if (!NOT_COPY_RE.test(items[i].textContent || '')) return items[i];
    }
    return null;
  }

  /**
   * Starts adding the link to the error dialogs and field popups in this document.
   * options.t(key) gives a text, options.shot() asks the service worker for a
   * screenshot and resolves when it has one, options.report({ message,
   * details }) hands the result to the service worker, which opens the panel.
   * Returns a handle whose detach() removes it all.
   */
  function attach(doc, options) {
    var win = doc.defaultView;
    var detached = false;
    var busy = false;
    var containers = new win.MutationObserver(onContainers);
    var dialogs = new win.MutationObserver(onDialogs);
    var waiting = [];
    var tips = new Map();

    if (doc.body) start();
    else doc.addEventListener('DOMContentLoaded', start, { once: true });

    function start() {
      if (detached || !doc.body) return;
      containers.observe(doc.body, { childList: true });
      var children = doc.body.children;
      for (var i = 0; i < children.length; i++) watch(children[i]);
    }

    function watch(node) {
      if (node.nodeType !== 1 || !node.classList.contains(CONTAINER_CLASS)) return;
      dialogs.observe(node, { childList: true });
      for (var i = 0; i < node.children.length; i++) prepare(node.children[i]);
    }

    function onContainers(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) watch(added[j]);
      }
    }

    function onDialogs(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var removed = mutations[i].removedNodes;
        for (var k = 0; k < removed.length; k++) unwatchTip(removed[k]);
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) prepare(added[j]);
      }
    }

    /** A new dialog: the link now, or as soon as BC has drawn Share details. */
    function prepare(node) {
      if (node.nodeType !== 1) return;
      if (node.classList.contains(TIP_CLASS)) { watchTip(node); return; }
      if (!node.classList.contains(DIALOG_CLASS)) return;
      if (place(node)) return;
      var watcher = new win.MutationObserver(function () {
        if (detached || place(node)) stop();
      });
      var timer = setTimeout(stop, PLACE_WAIT_MS);
      function stop() {
        clearTimeout(timer);
        watcher.disconnect();
        var at = waiting.indexOf(watcher);
        if (at !== -1) waiting.splice(at, 1);
      }
      waiting.push(watcher);
      watcher.observe(node, { childList: true, subtree: true });
    }

    /** A field popup: the link now, and again should BC redraw its buttons. */
    function watchTip(tip) {
      if (tips.has(tip)) return;
      var watcher = new win.MutationObserver(function () {
        if (!detached) decorate(tip);
      });
      tips.set(tip, watcher);
      watcher.observe(tip, { childList: true, subtree: true });
      decorate(tip);
    }

    function unwatchTip(node) {
      var watcher = tips.get(node);
      if (!watcher) return;
      watcher.disconnect();
      tips.delete(node);
    }

    function decorate(tip) {
      var share = tipShare(tip);
      if (!share || tip.querySelector('[' + MARK + ']')) return;
      var row = tip.querySelector(TIP_ROW_SEL);
      var link = makeLink(share, function () { run(tip, share, TIP_CAPTION_SEL); });
      row.classList.add(ROW_CLASS);
      row.insertBefore(link, row.firstChild);
    }

    /** The Report a problem link, for a dialog or a field popup. */
    function makeLink(share, action) {
      var link = doc.createElement('button');
      link.type = 'button';
      link.className = LINK_CLASS;
      link.setAttribute(MARK, '');
      var label = doc.createElement('span');
      label.textContent = options.t('bpBug');
      var icon = peopleIcon();
      if (icon) link.appendChild(icon);
      link.appendChild(label);
      // The colour of the icons and text beside it, so a theme follows.
      link.style.color = win.getComputedStyle(share.querySelector('svg') || share).color;
      arm(link, action);
      return link;
    }

    function peopleIcon() {
      return BCBuddy.Shortcuts && BCBuddy.Shortcuts.peopleSvg ? BCBuddy.Shortcuts.peopleSvg(doc) : null;
    }

    /** A real click on our button runs the action; the focus stays where it is. */
    function arm(button, action) {
      // A field popup belongs to the field with the focus: taking it may close it.
      button.addEventListener('mousedown', function (event) { event.preventDefault(); });
      button.addEventListener('click', function (event) {
        if (!event.isTrusted) return;
        // Not when the page has stretched it or made it see-through (match.js).
        if (typeof BCBuddy.clickTargetIntact === 'function' && !BCBuddy.clickTargetIntact(button)) return;
        event.preventDefault();
        event.stopPropagation();
        action();
      });
    }

    /** Puts the link on the Share details row. True when it is there. */
    function place(dialog) {
      if (dialog.querySelector('[' + MARK + ']')) return true;
      if (!isErrorDialog(dialog)) return false;
      var share = dialog.querySelector(SHARE_SEL);
      var provider = share.closest(PROVIDER_SEL);
      if (!provider) return false;

      var link = makeLink(share, function () { run(dialog, share, CAPTION_SEL); });
      // First in the row, floated to the right: BC's own button keeps its place.
      provider.insertBefore(link, provider.firstChild);
      return true;
    }

    /** The whole job, from the user's click. */
    function run(box, share, captionSel) {
      if (busy || detached) return;
      busy = true;
      var caption = box.querySelector(captionSel);
      var message = clean(caption ? (caption.textContent || caption.getAttribute('title') || '') : '', MAX_MESSAGE);
      doc.documentElement.setAttribute(CAPTURING, '');

      // The screenshot first, while the dialog is the only thing on screen;
      // the click is still recent enough for the copy that follows.
      Promise.resolve(options.shot()).catch(function () { return null; }).then(function () {
        return copyDetails(share);
      }).then(function (details) {
        options.report({ message: message, details: details });
      }).catch(function () {
        options.report({ message: message, details: '' });
      }).then(function () {
        doc.documentElement.removeAttribute(CAPTURING);
        busy = false;
      });
    }

    /**
     * Opens Share details if it is not open yet, clicks Copy error details and
     * reads what BC copied. An open menu is used as it is.
     * Resolves '' when anything is not as expected.
     */
    function copyDetails(share) {
      return new Promise(function (resolve) {
        var text = '';
        var finished = false;
        var timer = 0;

        function finish() {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          win.removeEventListener('copy', onWindowCopy, true);
          // Leave the menu closed whatever happened.
          if (share.getAttribute('aria-expanded') === 'true') share.click();
          resolve(clean(text, MAX_DETAILS));
        }

        // BC copies with a one-off capturing listener on the document and
        // execCommand('copy'). Ours is added on the window, which runs first,
        // and adds one on the document that runs after BC's has filled in the
        // clipboard data.
        function onWindowCopy() {
          doc.addEventListener('copy', function (event) {
            try { text = event.clipboardData.getData('text/plain'); } catch (e) { text = ''; }
            setTimeout(finish, 0);
          }, { capture: true, once: true });
        }
        win.addEventListener('copy', onWindowCopy, true);

        timer = setTimeout(finish, MENU_WAIT_MS + COPY_WAIT_MS);
        if (share.getAttribute('aria-expanded') !== 'true') share.click();
        var started = Date.now();
        (function pick() {
          if (finished) return;
          var item = pickCopyItem(doc.querySelectorAll(ITEM_SEL));
          if (item) { item.click(); return; }
          if (Date.now() - started > MENU_WAIT_MS) { finish(); return; }
          setTimeout(pick, 30);
        })();
      });
    }

    function detach() {
      detached = true;
      containers.disconnect();
      dialogs.disconnect();
      waiting.forEach(function (watcher) { watcher.disconnect(); });
      waiting = [];
      tips.forEach(function (watcher) { watcher.disconnect(); });
      tips.clear();
      doc.documentElement.removeAttribute(CAPTURING);
      var rows = doc.querySelectorAll('.' + ROW_CLASS);
      for (var r = 0; r < rows.length; r++) rows[r].classList.remove(ROW_CLASS);
      var links = doc.querySelectorAll('[' + MARK + ']');
      for (var i = 0; i < links.length; i++) links[i].remove();
    }

    return { detach: detach };
  }

  BCBuddy.ErrorReport = {
    MARK: MARK,
    CAPTURING: CAPTURING,
    MAX_MESSAGE: MAX_MESSAGE,
    MAX_DETAILS: MAX_DETAILS,
    clean: clean,
    isErrorDialog: isErrorDialog,
    tipShare: tipShare,
    isAppWindow: isAppWindow,
    pickCopyItem: pickCopyItem,
    attach: attach
  };
})(typeof self !== 'undefined' ? self : this);
