/*
 * BC Buddy - the panel docked on the right of Business Central's page, in a
 * frame that lib/dockpanel.js adds. It opens on a start view with one entry
 * per thing it can do: Report a problem and Feedback or a suggestion (both
 * Help & feedback, help.js, with the type set by the entry), and the keyboard
 * shortcuts. Each shows only while its switch is on. The back arrow in the
 * header returns to the start view; a report in progress is kept.
 *
 * It starts only with the one-time token the service worker gave our content
 * script: anyone else who frames or opens this page gets an empty one.
 *
 * The shortcuts view connects to its tab's top frame, whose content script
 * sends the sections to show and sends them again when the page or the
 * cursor's place changes (listen() in shortcuts.js).
 *
 * What arrives over the port was partly read from the page (action names
 * from tooltips), so it is checked and capped here and only ever put on the
 * page as text.
 */
(function () {
  'use strict';

  var BCBuddy = self.BCBuddy;
  var MAX_SECTIONS = 8;
  var MAX_ROWS = 60;
  var MAX_TEXT = 160;

  var list = document.getElementById('list');
  var empty = document.getElementById('empty');
  var windowId = null;
  var tabId = null;
  var tabPort = null;
  // 'home', 'shortcuts' or 'help', once known.
  var view = '';
  // Help & feedback and the keyboard shortcuts are switched on; a view whose
  // switch is off is not offered.
  var helpOn = false;
  var shortcutsOn = false;

  // Which entry Help & feedback was opened from: 'Bug' or 'Improvement'.
  var helpType = 'Bug';

  Promise.all([BCBuddy.loadLanguage(), BCBuddy.loadSettings().catch(function () { return null; })]).then(function (r) {
    takeSwitches(r[1]);
    return allowedFrame().then(function (ok) {
      if (ok) start();
      else document.body.textContent = '';
    });
  });

  /** The service worker knows the token it gave our content script, once. */
  function allowedFrame() {
    var token = new URLSearchParams(window.location.search).get('dock') || '';
    return chrome.runtime.sendMessage({ type: 'bcb:dock-check', token: token })
      .then(function (res) { return !!(res && res.ok); }, function () { return false; });
  }

  function takeSwitches(settings) {
    helpOn = !!(settings && (BCBuddy.feedbackOn ? BCBuddy.feedbackOn(settings) : settings.feedbackEnabled));
    shortcutsOn = !!(settings && BCBuddy.shortcutsOn(settings));
  }

  /** The start view offers what is switched on. */
  function showEntries() {
    document.getElementById('go-bug').hidden = !helpOn;
    document.getElementById('go-idea').hidden = !helpOn;
    document.getElementById('go-shortcuts').hidden = !shortcutsOn;
    document.getElementById('home-empty').hidden = helpOn || shortcutsOn;
  }

  /**
   * A switch turned on or off on the options page (or by IT) applies here at
   * once: the start view follows, and a view whose switch went off gives
   * way to it. A report in progress stays in its draft.
   */
  function refreshSwitches() {
    BCBuddy.loadSettings().catch(function () { return null; }).then(function (settings) {
      takeSwitches(settings);
      showEntries();
      if ((view === 'help' && !helpOn) || (view === 'shortcuts' && !shortcutsOn)) setView('home');
    });
  }

  /**
   * The language picked on the options page applies here at once: the
   * fixed texts, the title and everything Help & feedback drew. The report
   * in progress stays as it is.
   */
  function relocalize() {
    BCBuddy.loadLanguage().then(function () {
      BCBuddy.applyI18n();
      showTitle();
      if (BCBuddy.HelpPanel.relocalize) BCBuddy.HelpPanel.relocalize();
    });
  }

  /** To the top frame of the tab the panel is docked in. */
  function tellPage(type) {
    if (tabId === null) return;
    chrome.tabs.sendMessage(tabId, { type: type }, { frameId: 0 }).catch(function () {});
  }

  function showTitle() {
    var title = BCBuddy.t(view === 'help' ? (helpType === 'Improvement' ? 'bpIdea' : 'bpBug')
      : view === 'shortcuts' ? 'scIconLabel' : 'bpTitle');
    document.getElementById('title').textContent = title;
    document.title = title;
  }

  function start() {
    BCBuddy.applyI18n();
    var docs = document.getElementById('docs');
    docs.href = BCBuddy.Shortcuts.DOCS[0][1];
    document.getElementById('version').textContent = chrome.runtime.getManifest().version;
    document.getElementById('docs-site').href = 'https://fvet.github.io/bcbuddy/';

    document.getElementById('settings').addEventListener('click', function (event) {
      if (!event.isTrusted) return;
      // Each view's gear opens its own settings panel.
      var message = { type: 'bcb:open-options' };
      if (view === 'help') message.panel = 'feedback';
      chrome.runtime.sendMessage(message).catch(function () {});
    });

    document.getElementById('back').addEventListener('click', function (event) {
      if (!event.isTrusted) return;
      // A report with content asks first, as the bin does.
      if (view === 'help' && BCBuddy.HelpPanel.confirmLeave()) return;
      setView('home');
    });
    document.getElementById('go-bug').addEventListener('click', function (event) {
      if (event.isTrusted) setView('help', 'Bug');
    });
    document.getElementById('go-idea').addEventListener('click', function (event) {
      if (event.isTrusted) setView('help', 'Improvement');
    });
    document.getElementById('go-shortcuts').addEventListener('click', function (event) {
      if (event.isTrusted) setView('shortcuts');
    });
    showEntries();

    document.getElementById('dock-close').addEventListener('click', function (event) {
      if (event.isTrusted) tellPage('bcb:dock-close');
    });
    document.getElementById('dock-fold').addEventListener('click', function (event) {
      if (event.isTrusted) tellPage('bcb:dock-fold');
    });
    // A frame cannot close itself; the page drops it (lib/dockpanel.js).
    BCBuddy.closePanel = function () { tellPage('bcb:dock-close'); };

    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes[BCBuddy.LANGUAGE_KEY]) relocalize();
      if ((area === 'local' && changes[BCBuddy.STORAGE_KEY]) || area === 'managed') refreshSwitches();
    });

    chrome.tabs.getCurrent().then(function (tab) {
      windowId = tab.windowId;
      BCBuddy.tabId = tab.id;
      follow(tab.id);
      startView();
    });

    // A reload or another address in the same tab: its content script is new.
    chrome.tabs.onUpdated.addListener(function (id, change) {
      if (id === tabId && change.status === 'complete') follow(id, true);
    });
  }

  /**
   * The start view, or the report when one from an error dialog is waiting;
   * help.js takes it from there.
   */
  function startView() {
    var key = 'bcbErrorReport:' + BCBuddy.tabId;
    chrome.storage.session.get(key).then(function (obj) {
      if (obj && obj[key]) setView('help', 'Bug');
      else setView('home');
    }, function () { setView('home'); });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'session' && changes[key] && changes[key].newValue) setView('help', 'Bug');
    });
  }

  var VIEWS = ['home', 'shortcuts', 'help'];

  /**
   * Shows one view. A view whose switch is off shows the start view. Help &
   * feedback takes the type its entry on the start view gave it, 'Bug' or
   * 'Improvement'.
   */
  function setView(want, type) {
    if (VIEWS.indexOf(want) === -1) want = 'home';
    if ((want === 'help' && !helpOn) || (want === 'shortcuts' && !shortcutsOn)) want = 'home';
    view = want;
    document.getElementById('view-home').hidden = want !== 'home';
    document.getElementById('view-help').hidden = want !== 'help';
    document.getElementById('view-shortcuts').hidden = want !== 'shortcuts';
    document.getElementById('back').hidden = want === 'home';
    document.getElementById('help-discard').hidden = true;
    // Help & feedback is titled after the entry it was opened from.
    if (want === 'help' && type) helpType = type === 'Improvement' ? 'Improvement' : 'Bug';
    showTitle();
    if (want === 'help') {
      BCBuddy.HelpPanel.start(windowId, function () { setView('home'); });
      BCBuddy.HelpPanel.shown(helpType);
    }
  }

  function follow(id, again) {
    if (id === tabId && tabPort && !again) return;
    // The list stays while the same tab is asked again: Business Central
    // reports a finished load as you move around, and emptying the list until
    // the answer is back makes the panel flash.
    if (id !== tabId) show(null);
    if (tabPort) tabPort.disconnect();
    tabId = id;
    tabPort = null;
    var port;
    try {
      port = chrome.tabs.connect(id, { name: 'bcb-shortcuts', frameId: 0 });
    } catch (e) { show(null); return; }
    tabPort = port;
    port.onMessage.addListener(function (message) {
      if (port !== tabPort || !message) return;
      if (message.type === 'sections') show(clean(message.sections));
      else if (message.type === 'none') show(null);
    });
    port.onDisconnect.addListener(function () {
      void chrome.runtime.lastError; // no BC Buddy in that tab
      if (port === tabPort) { tabPort = null; show(null); }
    });
  }

  function text(value) {
    return typeof value === 'string' ? value.slice(0, MAX_TEXT) : '';
  }

  /** [{ title, note, rows: [[keys, text]] }] with every field a short string. */
  function clean(sections) {
    if (!Array.isArray(sections)) return null;
    return sections.slice(0, MAX_SECTIONS).map(function (section) {
      section = section || {};
      var rows = Array.isArray(section.rows) ? section.rows.slice(0, MAX_ROWS) : [];
      return {
        title: text(section.title),
        note: text(section.note),
        rows: rows.filter(Array.isArray).map(function (row) { return [text(row[0]), text(row[1])]; })
          .filter(function (row) { return row[0] && row[1]; })
      };
    }).filter(function (section) { return section.title && section.rows.length; });
  }

  function el(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
  }

  function keys(value) {
    var dt = el('dt');
    BCBuddy.Shortcuts.keyLines(value, el).forEach(function (line) { dt.appendChild(line); });
    return dt;
  }

  var drawn; // what the list shows now, so the same answer draws nothing

  function show(sections) {
    var next = JSON.stringify(sections);
    if (next === drawn) return;
    drawn = next;
    list.textContent = '';
    empty.hidden = !!(sections && sections.length);
    if (!sections) return;
    sections.forEach(function (section) {
      var card = el('section', 'card');
      card.appendChild(el('h2', '', section.title));
      if (section.note) card.appendChild(el('p', 'note', section.note));
      var dl = el('dl');
      section.rows.forEach(function (row) {
        dl.appendChild(keys(row[0]));
        dl.appendChild(el('dd', '', row[1]));
      });
      card.appendChild(dl);
      list.appendChild(card);
    });
  }
})();
