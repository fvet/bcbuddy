/*
 * BC Buddy - the side panel docked in Business Central's page, in a
 * browser tab and in an installed web app alike.
 *
 * It is an extension page (sidepanel/sidepanel.html), in an iframe on
 * the right, inside a closed shadow root: the page cannot read what is typed
 * or captured in it. The service worker hands out a one-time token for each
 * frame, and the panel stays empty without it (sidepanel.js), so a page that
 * frames the panel itself gets nothing. BC's client frame makes room as it
 * does for the shortcuts panel, and the left edge resizes it (panes.js).
 *
 * Closing hides the panel and drops the frame a moment later, after the
 * report's draft is saved, so it opens on the start view again.
 *
 * Top frame only, in Business Central, while Help & feedback is on
 * (content.js). Cost: nothing until it is opened; then one element and one or
 * two attributes on <html>. No observer and no listener on the page.
 */
(function (root) {
  'use strict';
  var BCBuddy = root.BCBuddy || (root.BCBuddy = {});
  var DOCK_ID = 'bcb-dock';
  var OPEN_ATTR = 'data-bcb-keys-open';
  var FOLD_ATTR = 'data-bcb-keys-collapsed';
  // Longer than the panel waits before it saves the draft (help.js).
  var DROP_MS = 700;

  function create(doc, t) {
    var win = doc.defaultView;
    var host = null;
    var shadow = null;
    var frame = null;
    var strip = null;
    var open = false;
    var folded = false;
    var dropTimer = 0;
    // Counts the requests for a token, so a late answer is dropped.
    var asked = 0;

    function paint() {
      var html = doc.documentElement;
      if (open) html.setAttribute(OPEN_ATTR, '');
      else html.removeAttribute(OPEN_ATTR);
      if (open && folded) html.setAttribute(FOLD_ATTR, '');
      else html.removeAttribute(FOLD_ATTR);
      if (!host) return;
      host.hidden = !open;
      strip.style.display = folded ? 'flex' : 'none';
      if (frame) frame.style.display = folded ? 'none' : '';
    }

    function build() {
      host = doc.createElement('div');
      host.id = DOCK_ID;
      shadow = host.attachShadow({ mode: 'closed' });
      // Shown alone while folded: BC Buddy's icon, to open the panel again.
      strip = doc.createElement('button');
      strip.type = 'button';
      strip.title = t('scExpand');
      strip.setAttribute('aria-label', t('scExpand'));
      strip.style.cssText = 'display:none;align-items:center;justify-content:center;width:32px;height:32px;' +
        'margin:10px auto 0;padding:0;border:0;background:none;color:inherit;cursor:pointer';
      var icon = BCBuddy.Shortcuts.peopleSvg(doc);
      if (icon) strip.appendChild(icon);
      strip.addEventListener('click', function (event) {
        if (event.isTrusted) unfold();
      });
      shadow.appendChild(strip);
      doc.body.appendChild(host);
    }

    function dropFrame() {
      win.clearTimeout(dropTimer);
      asked++;
      if (frame) frame.remove();
      frame = null;
    }

    function loadFrame() {
      dropFrame();
      var mine = asked;
      var theme = BCBuddy.Shortcuts.theme(doc);
      host.setAttribute('data-theme', theme);
      chrome.runtime.sendMessage({ type: 'bcb:dock-open' }).then(function (res) {
        if (mine !== asked || !res || typeof res.token !== 'string') return;
        frame = doc.createElement('iframe');
        frame.src = chrome.runtime.getURL('src/sidepanel/sidepanel.html') +
          '?theme=' + theme + '&dock=' + encodeURIComponent(res.token);
        // For Copy and Email (draft). The extension's own origin is named: the
        // address above is the per-session one, which redirects to it, and the
        // short form would allow only the address itself.
        frame.allow = 'clipboard-write chrome-extension://' + chrome.runtime.id;
        frame.style.cssText = 'flex:1;border:0;width:100%';
        shadow.appendChild(frame);
        paint();
      }).catch(function () { /* extension reloaded */ });
    }

    function show() {
      if (!host) build();
      var header = doc.getElementById('O365_NavHeader');
      host.style.top = (header ? Math.round(header.getBoundingClientRect().bottom) : 0) + 'px';
      open = true;
      loadFrame();
      paint();
    }

    function close() {
      if (!open) return;
      open = false;
      paint();
      win.clearTimeout(dropTimer);
      dropTimer = win.setTimeout(dropFrame, DROP_MS);
    }

    function unfold() {
      folded = false;
      paint();
    }

    return {
      toggle: function () {
        if (open) close();
        else show();
      },
      /** Opens the panel, or unfolds it; an open one stays as it is. */
      show: function () {
        if (!open) { folded = false; show(); } else if (folded) unfold();
      },
      close: close,
      fold: function () {
        if (!open) return;
        folded = true;
        paint();
      },
      /** Out of the picture while a screenshot is taken. */
      setCapturing: function (on) { if (host) host.style.visibility = on ? 'hidden' : ''; },
      isOpen: function () { return open; },
      detach: function () {
        close();
        dropFrame();
        if (host) host.remove();
        host = null;
      }
    };
  }

  BCBuddy.DockPanel = { ID: DOCK_ID, create: create };
})(typeof self !== 'undefined' ? self : this);
