/*
 * BC Buddy - options page.
 * Changes are saved automatically (after a short delay).
 */
(function () {
  'use strict';

  var BCBuddy = self.BCBuddy;
  var t = BCBuddy.t;

  var page = {
    state: {
      settings: null,
      // The shared file's address when IT set it by browser policy; the field
      // is locked then.
      policyUrl: '',
      // What IT set by browser policy (chrome.storage.managed), as read; see
      // page.locked().
      policy: {},
      // How BC Buddy was installed (chrome.management); 'admin' when IT
      // pushed it. Empty until known, and then the samples stay hidden.
      installType: '',
      testUrl: '',
      panel: 'webclient',
      ctx: null,
      // Hash of the settings we last wrote ourselves, to tell our own change
      // event apart from someone else's.
      lastWriteHash: '',
      saveTimer: null,
      // Which rule is being dragged right now (null = none).
      dragIndex: null,
      // Which rules are expanded, by id. Rules start collapsed so a long list
      // stays easy to scan.
      expanded: {}
    },
    el: {},
    t: t,
    TRIMMED_TYPES: ['text', 'url', 'search'],
    // The three areas, each with its switch in front of its panel heading.
    AREAS: ['webClientEnabled', 'environmentsEnabled', 'feedbackEnabled'],
    SUBJECT_KEYS: ['feedbackSubjectBug', 'feedbackSubjectIdea'],
    URGENT_FIELDS: [
      { setting: 'feedbackUrgentText', clean: 'cleanUrgentText', invalid: 'feedbackUrgentTextInvalid', localized: true },
      { setting: 'feedbackUrgentLink', clean: 'cleanUrgentLink', invalid: 'feedbackUrgentLinkInvalid' }
    ],
    UI_KEY: 'ui',
    SAMPLE_URL: 'https://businesscentral.dynamics.com/c1cf0fd8-6b50-4d5a-8627-9ea2c09c6811/' +
      'Sandbox?company=CRONUS%20BE&page=1'
  };

  page.state.testUrl = page.SAMPLE_URL;

  /* -------------------------------------------------------------- rendering */

  page.renderAll = function () {
    // Settings changed under us (or the page just opened): an undo from
    // before would now put back something else.
    page.setResetStatus('');
    page.renderWebClient();
    page.el.hostedUrl.value = page.state.settings.hosted.url;
    page.el.testUrl.value = page.state.testUrl;

    page.renderAreas();
    page.renderFeedback();
    page.refreshContext();
    page.renderHosted();
  };

  /**
   * The settings IT (by policy) or the shared file decide, as
   * an object from setting name to 'policy' or 'shared'; see BCBuddy.lockedKeys(). Worked out again
   * every time, so a new policy or sync counts at once.
   */
  page.locked = function () {
    return BCBuddy.lockedKeys(page.state.settings, page.state.policy);
  };

  page.isLocked = function (key) {
    return Object.prototype.hasOwnProperty.call(page.locked(), key);
  };

  /**
   * Each area's switch, its nav item and the dimming of its panel. An
   * area that is off stays editable: the dimming only says it does nothing
   * in Business Central right now.
   */
  page.renderAreas = function () {
    var s = page.state.settings;
    page.AREAS.forEach(function (key) {
      var on = s[key] === true;
      page.el[key].checked = on;
      document.querySelectorAll('.panel[data-area="' + key + '"]').forEach(function (panel) {
        panel.classList.toggle('area--off', !on);
      });
      var item = document.querySelector('.nav__item[data-area-nav="' + key + '"]');
      if (item) {
        item.classList.toggle('nav__item--on', on);
        item.classList.toggle('nav__item--off', !on);
      }
      var said = document.querySelector('[data-area-state="' + key + '"]');
      if (said) said.textContent = on ? '' : ' ' + t('navAreaOff');
    });
    page.renderLocks();
  };

  /**
   * Every control with data-lock="key" is read-only while that key is
   * locked, with "Set by your organisation." (data-lock-note) beside it.
   * Switches and lists are disabled, text fields read-only so they can still
   * be read and copied.
   */
  page.renderLocks = function () {
    var locked = page.locked();
    var has = function (key) { return Object.prototype.hasOwnProperty.call(locked, key); };
    document.querySelectorAll('[data-lock]').forEach(function (control) {
      var on = has(control.dataset.lock);
      if (control.matches('input[type="checkbox"], select')) {
        control.disabled = on;
      } else {
        control.readOnly = on;
      }
    });
    // An invalid policy value locks its field empty; the note says why.
    var invalid = BCBuddy.invalidPolicyKeys(page.state.policy);
    document.querySelectorAll('[data-lock-note]').forEach(function (note) {
      note.hidden = !has(note.dataset.lockNote);
      note.textContent = t(invalid.indexOf(note.dataset.lockNote) !== -1 ? 'policyInvalid' : 'hostedManaged');
    });
  };

  /** The language on this page: the texts below are shown and saved in it. */
  page.lang = function () { return BCBuddy.currentLanguage(); };

  /** The name of a language as the picker spells it. */
  page.languageName = function (code) {
    var option = document.querySelector('#language option[value="' + code + '"]');
    return option ? option.textContent : code;
  };

  page.renderFeedback = function () {
    var s = page.state.settings;
    var el = page.el;
    var lang = page.lang();
    var values = BCBuddy.priorityValues(s.feedbackPriorities, [lang]);
    page.fill(el.feedbackEmail, s.feedbackEmail);
    el.feedbackLanguageHint.textContent = t('feedbackLanguageHint', [page.languageName(lang)]);

    // Empty is no priority field: then the default, the urgent message and
    // its link have nothing to be about, and are not shown.
    page.fill(el.feedbackPriorities, values.join('\n'));
    el.feedbackPrioritiesSample.hidden = values.length > 0 || page.isLocked('feedbackPriorities');
    document.querySelectorAll('[data-needs-priorities]').forEach(function (row) {
      row.hidden = !values.length;
    });

    var select = el.feedbackDefaultPriority;
    select.textContent = '';
    [''].concat(values).forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value || t('feedbackPriorityNone');
      select.appendChild(option);
    });
    var found = BCBuddy.findPriority(s.feedbackDefaultPriority, s.feedbackPriorities);
    select.value = found ? values[found.index] : '';

    // A subject left at the standard one shows it, so nobody has to guess;
    // without priorities, without {prio}.
    page.SUBJECT_KEYS.forEach(function (key) {
      page.fill(el[key], BCBuddy.localizedText(s[key], [lang]) || page.defaultSubject(key));
    });
    el.feedbackSubjectTokens.innerHTML = page.subjectTokenLine(values.length > 0);
    page.URGENT_FIELDS.forEach(function (spec) {
      page.fill(el[spec.setting], spec.localized ? BCBuddy.localizedText(s[spec.setting], [lang]) : s[spec.setting]);
    });
    page.renderFallbackNotes();
    page.renderLocks();
  };

  /**
   * Under a text that has no version in this page's language yet: people in
   * that language see another one (English first), so say so.
   */
  page.renderFallbackNotes = function () {
    var s = page.state.settings;
    var lang = page.lang();
    var lacks = function (value) {
      return !!value && typeof value === 'object' && !Object.prototype.hasOwnProperty.call(value, lang);
    };
    var missing = {
      feedbackPriorities: Array.isArray(s.feedbackPriorities) && s.feedbackPriorities.some(lacks),
      feedbackUrgentText: lacks(s.feedbackUrgentText),
      feedbackSubjectBug: lacks(s.feedbackSubjectBug),
      feedbackSubjectIdea: lacks(s.feedbackSubjectIdea)
    };
    document.querySelectorAll('[data-fallback-note]').forEach(function (note) {
      var on = !!missing[note.dataset.fallbackNote];
      note.hidden = !on;
      note.textContent = on ? t('feedbackNotTranslated', [page.languageName(lang)]) : '';
    });
  };

  /** The built-in subject for that field, as the side panel would use it. */
  page.defaultSubject = function (key) {
    var template = t(key === 'feedbackSubjectIdea' ? 'spSubjectDefaultIdea' : 'spSubjectDefaultBug');
    var hasPriorities = BCBuddy.priorityValues(page.state.settings.feedbackPriorities, [page.lang()]).length > 0;
    return hasPriorities ? template : BCBuddy.fillSubject(template, { prio: '' });
  };

  /** Not while someone is typing in it: a half-typed value is not saved yet. */
  page.fill = function (field, value) {
    if (document.activeElement !== field) field.value = value;
  };

  /**
   * The priorities as typed, one per line: [] for none typed (no priority
   * field), undefined when the list cannot be saved as it stands:
   * too many lines, a line too long, the same name twice or a character a
   * subject line cannot hold. Nothing typed is dropped quietly.
   */
  page.readPriorities = function () {
    var lines = page.el.feedbackPriorities.value.split(/\r?\n/)
      .map(function (line) { return line.trim(); })
      .filter(Boolean);
    if (!lines.length) return [];
    if (lines.length > BCBuddy.MAX_PRIORITIES) return undefined;
    var clean = BCBuddy.cleanPriorities(lines);
    return clean && clean.length === lines.length ? lines : undefined;
  };

  /**
   * For each typed line, the item of `shown` (what the box showed before) it
   * stands for, or -1 for a new one. With the same number of lines it is
   * position by position, so typing a translation over a list keeps every
   * item and its other languages. Otherwise the lines that stayed the same
   * are matched, and one line that changed against one that went is a
   * rename; any other change makes new items, never a guess.
   */
  page.matchLines = function (shown, lines) {
    var n = shown.length, m = lines.length, map = [], i, j;
    if (n === m) {
      for (j = 0; j < m; j++) map.push(j);
      return map;
    }
    var d = [];
    for (i = 0; i <= n; i++) d.push(new Array(m + 1).fill(0));
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        d[i][j] = shown[i] === lines[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
      }
    }
    map = new Array(m).fill(-1);
    for (i = 0, j = 0; i < n && j < m;) {
      if (shown[i] === lines[j]) { map[j++] = i++; }
      else if (d[i + 1][j] >= d[i][j + 1]) i++;
      else j++;
    }
    var gone = shown.map(function (x, k) { return k; }).filter(function (k) { return map.indexOf(k) === -1; });
    var fresh = map.map(function (x, k) { return k; }).filter(function (k) { return map[k] === -1; });
    if (gone.length === 1 && fresh.length === 1) map[fresh[0]] = gone[0];
    return map;
  };

  /**
   * Stores the typed lines as the priorities of this page's language. The
   * items keep their other languages (see matchLines()); the first list ever
   * typed is plain text for every language. The default priority follows its
   * item, and is none when that item is gone.
   */
  page.setPriorities = function (lines) {
    var s = page.state.settings;
    var lang = page.lang();
    var max = BCBuddy.MAX_PRIORITY_LENGTH;
    var old = BCBuddy.cleanPriorities(s.feedbackPriorities);
    var shown = BCBuddy.priorityValues(old, [lang]);
    var map = old.length ? page.matchLines(shown, lines) : lines.map(function () { return -1; });
    var items = lines.map(function (line, j) {
      var from = map[j];
      if (from < 0) return old.length ? BCBuddy.setLocalizedText('', lang, line, max) : line;
      return line === shown[from] ? old[from] : BCBuddy.setLocalizedText(old[from], lang, line, max);
    });
    var found = BCBuddy.findPriority(s.feedbackDefaultPriority, old);
    var follow = found ? items[map.indexOf(found.index)] : undefined;
    s.feedbackPriorities = BCBuddy.cleanPriorities(items);
    s.feedbackDefaultPriority = BCBuddy.cleanDefaultPriority(
      follow === undefined ? s.feedbackDefaultPriority : BCBuddy.localizedText(follow, [lang]), s.feedbackPriorities);
    page.renderFeedback();
    page.save();
  };

  /**
   * Stores a text for this page's language, keeping the others. Before
   * anything was typed it is one plain text for every language.
   */
  page.setText = function (key, text, max) {
    var s = page.state.settings;
    s[key] = s[key] ? BCBuddy.setLocalizedText(s[key], page.lang(), text, max) : BCBuddy.cleanLocalized(text, max);
  };

  /**
   * The example priorities in every language BC Buddy has, so the list is
   * right for each of them at once; the page's own language when the others
   * cannot be read.
   */
  page.sampleItems = function () {
    var own = t('feedbackPrioritiesSample').split('\n');
    return Promise.all(BCBuddy.LANGUAGES.map(function (lang) {
      return BCBuddy.readMessages(lang);
    })).then(function (all) {
      var lists = all.map(function (messages) {
        return messages && messages.feedbackPrioritiesSample ? messages.feedbackPrioritiesSample.split('\n') : null;
      });
      if (lists.some(function (list) { return !list || list.length !== own.length; })) return own;
      return own.map(function (x, i) {
        var item = {};
        BCBuddy.LANGUAGES.forEach(function (lang, k) { item[lang] = lists[k][i]; });
        return item;
      });
    }).catch(function () { return own; });
  };

  page.renderWebClient = function () {
    page.el.copyValuesEnabled.checked = page.state.settings.copyValues.enabled;
    page.el.weekNumbersEnabled.checked = page.state.settings.weekNumbers.enabled;
    page.el.maximizeEnabled.checked = page.state.settings.maximize.enabled;
    page.el.pinActionBarEnabled.checked = page.state.settings.pinActionBar.enabled;
    page.el.hideFactBoxEnabled.checked = page.state.settings.hideFactBox.enabled;
    page.el.highlightRowEnabled.checked = page.state.settings.highlightRow.enabled;
    page.el.resizePanesEnabled.checked = page.state.settings.resizePanes.enabled;
    page.el.stripeRowsEnabled.checked = page.state.settings.stripeRows.enabled;
    page.el.noAnimationsEnabled.checked = page.state.settings.noAnimations.enabled;
    page.el.styleMarksEnabled.checked = page.state.settings.styleMarks.enabled;
    page.el.hideNotificationsEnabled.checked = page.state.settings.hideNotifications.enabled;
    page.renderDropdown();
    var team = page.teamDefaults();
    page.el.resetWebClientLabel.textContent = t(team ? 'resetWebClientTeam' : 'resetWebClient');
    page.el.resetWebClient.title = t(team ? 'resetWebClientTeamTitle' : 'resetWebClientTitle');
  };

  /** True when Reset to defaults takes values from the shared file. */
  page.teamDefaults = function () {
    var hosted = page.state.settings.hosted;
    return hosted.active && Object.keys(hosted.webClient || {}).length > 0;
  };

  /**
   * Puts the Web client settings back to the defaults (see
   * BCBuddy.webClientDefaults) and offers to undo it. The area switch is not
   * part of it, as it is not part of an export.
   */
  page.resetWebClient = function () {
    var settings = page.state.settings;
    var before = BCBuddy.webClientOf(settings);
    var changed = BCBuddy.applyWebClient(settings, BCBuddy.webClientDefaults(settings));
    if (!changed) {
      page.setResetStatus(t('resetWebClientNone'), 'ok');
      return;
    }
    page.save();
    page.renderWebClient();
    page.setResetStatus(t('resetWebClientDone', [changed]), 'ok', function () {
      BCBuddy.applyWebClient(page.state.settings, before);
      page.save();
      page.renderWebClient();
      page.setResetStatus(t('resetWebClientUndone'), 'ok');
    });
  };

  /** The line under the Web client card; with `undo`, an Undo link after the text. */
  page.setResetStatus = function (text, kind, undo) {
    var status = page.el.resetStatus;
    status.textContent = text;
    status.className = 'sync-status' + (kind ? ' sync-status--' + kind : '');
    if (!undo) return;
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'sync-status__action';
    button.textContent = t('undo');
    button.addEventListener('click', undo);
    status.appendChild(button);
  };

  page.renderDropdown = function () {
    var dropdown = page.state.settings.dropdown;
    var Dropdowns = BCBuddy.Dropdowns;
    page.el.dropdownWidth.value = dropdown.width;
    page.el.dropdownHeight.value = dropdown.height;
    // No value beside the track: the slider's tooltip and what a screen
    // reader announces say how big the list gets.
    [[page.el.dropdownWidth, Dropdowns.WIDTH_FACTORS, dropdown.width],
      [page.el.dropdownHeight, Dropdowns.HEIGHT_FACTORS, dropdown.height]].forEach(function (slider) {
      var label = page.dropdownLabel(slider[1], slider[2]);
      slider[0].title = label;
      slider[0].setAttribute('aria-valuetext', label);
    });
  };

  /** A step says how much bigger than BC standard it is, rather than pixels. */
  page.dropdownLabel = function (factors, step) {
    if (step <= 1) return t('dropdownStandard');
    return Math.round(BCBuddy.Dropdowns.factor(factors, step) * 100) + '%';
  };

  page.refreshContext = function () {
    page.state.ctx = BCBuddy.parseUrl(page.state.testUrl);
    page.renderParsed();
    page.renderRules();
    page.renderHosted();
    page.renderStyles();
  };

  page.renderParsed = function () {
    var ctx = page.state.ctx;
    // Only what the URL actually reveals; empty fields are noise. Broadest
    // first, the way a BC URL nests them: tenant, environment, company.
    var pairs = [
      [t('labelTenant'), ctx.tenant],
      [t('labelEnvironment'), ctx.environment],
      [t('labelCompany'), ctx.company]
    ].filter(function (pair) { return pair[1]; });

    page.el.parsed.textContent = '';
    // An empty field has nothing to recognise yet: say nothing.
    var typed = String(page.state.testUrl || '').trim() !== '';
    if (!pairs.length && typed) {
      var empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = t('nothingRecognised');
      page.el.parsed.appendChild(empty);
    }
    pairs.forEach(function (pair) {
      var wrap = document.createElement('div');
      var dt = document.createElement('dt');
      dt.textContent = pair[0] + ':';
      var dd = document.createElement('dd');
      dd.textContent = pair[1] || '';
      wrap.appendChild(dt);
      wrap.appendChild(dd);
      page.el.parsed.appendChild(wrap);
    });

    var active = BCBuddy.findRule(BCBuddy.effectiveRules(page.state.settings), ctx);
    // No matching rule: the logo's own teal (the circle's fill), never grey.
    page.el.brandDot.style.fill = active ? active.color : '';
  };

  page.renderRules = function () {
    page.el.ruleList.textContent = '';
    page.state.settings.rules.forEach(function (rule, index) {
      page.el.ruleList.appendChild(page.createCard(rule, index, { kind: 'rule', readOnly: false }));
    });
    page.renderEmptyState();
    page.markWinner();
  };

  /**
   * The rule a BC tab at the test URL gets has its colour all round
   * (.rule--wins), so it stands out from rules that come later. Same order as
   * in the tab: own rules first, then the shared ones.
   */
  page.markWinner = function () {
    var settings = page.state.settings;
    var ctx = page.state.ctx;
    var found = false;
    [[page.el.ruleList, settings.rules], [page.el.hostedList, settings.hosted.rules]].forEach(function (pair) {
      var winner = -1;
      if (!found) {
        for (var i = 0; i < pair[1].length; i++) {
          if (BCBuddy.matchRule(pair[1][i], ctx)) { winner = i; found = true; break; }
        }
      }
      pair[0].querySelectorAll('.rule').forEach(function (card) {
        var wins = Number(card.dataset.index) === winner;
        card.classList.toggle('rule--wins', wins);
        var label = card.querySelector('[data-match]');
        if (label) label.textContent = wins ? t('matchYes') : '';
      });
    });
    // The style previews show the winner's colour.
    page.refreshStylePreviews();
  };

  page.renderHosted = function () {
    var hosted = page.state.settings.hosted.rules;
    page.el.hostedList.textContent = '';
    hosted.forEach(function (rule, index) {
      page.el.hostedList.appendChild(page.createCard(rule, index, { kind: 'rule', readOnly: true }));
    });
    page.el.sharedHead.hidden = !hosted.length;
    page.renderEmptyState();
    page.markWinner();
    page.renderHostedStatus();
  };

  page.renderStyles = function () {
    page.el.styleList.textContent = '';
    page.state.settings.styles.forEach(function (style, index) {
      page.el.styleList.appendChild(page.createCard(style, index, { kind: 'style', readOnly: false }));
    });

    page.el.hostedStyleList.textContent = '';
    page.state.settings.hosted.styles.forEach(function (style, index) {
      page.el.hostedStyleList.appendChild(page.createCard(style, index, { kind: 'style', readOnly: true }));
    });

    page.el.emptyStyles.hidden = page.state.settings.styles.length > 0 ||
      page.state.settings.hosted.styles.length > 0;

    // "The last style cannot go" no longer holds once there is a second one,
    // however it got there: Add style, Load samples, an import, a sync.
    if (page.state.settings.styles.length + page.state.settings.hosted.styles.length > 1 &&
        page.el.stylesStatus.textContent === t('lastStyle')) {
      page.setStylesStatus('', '');
    }
  };

  page.renderEmptyState = function () {
    var samples = page.samplesAllowed();
    page.el.emptyRules.hidden = page.state.settings.rules.length > 0 ||
      page.state.settings.hosted.rules.length > 0;
    page.el.loadSamples.hidden = !samples;
    page.renderEmptyText(samples);
  };

  /**
   * "Click Add rule, Load samples or import a configuration", with each of
   * those a link that does it. The placeholders are numbered, so a
   * translation can put them in any order; control characters stand in for
   * them while the text is split, as no translation contains one.
   */
  page.renderEmptyText = function (samples) {
    var el = page.el;
    var links = [[t('addRule'), function () { el.addRule.click(); }]];
    if (samples) links.push([t('loadSamples'), function () { el.loadSamples.click(); }]);
    links.push([t('emptyRulesImport'), function () {
      // The import result shows under the button there, so go along.
      goToPanel('settings');
      el.importFile.click();
    }]);
    var marks = links.map(function (link, index) { return String.fromCharCode(1 + index); });
    var text = t(samples ? 'emptyRulesSamples' : 'emptyRules', marks);
    el.emptyRules.textContent = '';
    text.split(/([\u0001-\u0003])/).forEach(function (part) {
      var link = part.length === 1 && links[part.charCodeAt(0) - 1];
      if (!link) {
        if (part) el.emptyRules.appendChild(document.createTextNode(part));
        return;
      }
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'empty__action';
      button.textContent = link[0];
      button.addEventListener('click', link[1]);
      el.emptyRules.appendChild(button);
    });
  };

  /**
   * The samples are for people who set BC Buddy up themselves. Where IT
   * installed it or set the shared file, the team's rules come from there,
   * and own rules from a sample would be checked before them. Fails closed:
   * an install type we do not know hides them too.
   */
  page.samplesAllowed = function () {
    var type = page.state.installType;
    return !page.urlManaged() && (type === 'normal' || type === 'development');
  };

  /** Resolves to how BC Buddy was installed, or '' when that cannot be told. */
  page.readInstallType = function () {
    return Promise.resolve().then(function () {
      return chrome.management.getSelf();
    }).then(function (info) {
      return String(info && info.installType || '');
    }, function () {
      return '';
    });
  };

  /** Style a new rule gets: Default, otherwise the first one, own before shared. */
  page.defaultStyleId = function () {
    var styles = page.state.settings.styles.concat(page.state.settings.hosted.styles);
    var preferred = BCBuddy.findById(styles, BCBuddy.DEFAULT_STYLE_ID);
    if (preferred) return preferred.id;
    return styles.length ? styles[0].id : '';
  };

  /**
   * Records what we are about to store, so the change event it causes can be
   * recognised as our own. See the storage listener in init().
   */
  page.markOwnWrite = function (settings) {
    page.state.lastWriteHash = BCBuddy.hash(BCBuddy.normalize(settings));
  };

  page.save = function () {
    if (page.state.saveTimer) clearTimeout(page.state.saveTimer);
    page.state.saveTimer = setTimeout(function () {
      page.markOwnWrite(page.state.settings);
      // Saving is silent; only report when it fails.
      BCBuddy.saveSettings(page.state.settings).then(null, function (err) {
        page.setStatus(t('saveFailed', err.message), true);
      });
    }, 250);
  };

  /**
   * Picks the open-tab URL the user probably means: a Business Central tab
   * wins, then the most recently used tab. Tabs without an http(s) URL (like
   * this options page) are skipped.
   */
  page.pickBrowsingTab = function (tabs) {
    var usable = (tabs || []).filter(function (tab) {
      return /^https?:/i.test(tab && tab.url ? tab.url : '');
    });
    if (!usable.length) return '';

    function score(tab) {
      // lastAccessed is not in every Chrome version; then "active" counts.
      return tab.lastAccessed || (tab.active ? 1 : 0);
    }
    usable.sort(function (a, b) {
      var bc = (BCBuddy.parseUrl(b.url).isbc ? 1 : 0) - (BCBuddy.parseUrl(a.url).isbc ? 1 : 0);
      return bc || score(b) - score(a);
    });
    return usable[0].url;
  };

  page.saveUi = function () {
    var payload = {};
    payload[page.UI_KEY] = { testUrl: page.state.testUrl, panel: page.state.panel };
    chrome.storage.local.set(payload);
  };

  BCBuddy.OptionsHelpers.install(page);
  BCBuddy.OptionsCards.install(page);
  BCBuddy.OptionsHosted.install(page);

  var state = page.state;
  var el = page.el;

  // The language picked in the header has to be in before the first text.
  BCBuddy.loadLanguage().then(init);

  function init() {
    document.title = t('optionsTitle');
    BCBuddy.applyI18n();
    [
      'status', 'testUrl', 'useCurrentTab', 'parsed', 'ruleList', 'emptyRules',
      'addRule', 'loadSamples', 'samplesStatus', 'stylesStatus', 'language', 'hostedUrl', 'syncNow',
      'hostedStatus', 'hostedList', 'importFile', 'importFileBtn',
      'exportDownload', 'transferStatus',
      'addStyle', 'styleList', 'hostedStyleList', 'emptyStyles',
      'sharedHead', 'clearShared', 'hostedManaged',
      'brandDot', 'maximizeEnabled', 'pinActionBarEnabled', 'highlightRowEnabled', 'noAnimationsEnabled',
      'hideNotificationsEnabled', 'copyValuesEnabled', 'weekNumbersEnabled', 'styleMarksEnabled',
      'resizePanesEnabled', 'hideFactBoxEnabled',
      'stripeRowsEnabled', 'resetWebClient', 'resetWebClientLabel', 'resetStatus',
      'dropdownWidth', 'dropdownHeight',
      'webClientEnabled', 'environmentsEnabled', 'feedbackEnabled', 'feedbackEmail',
      'feedbackPriorities', 'feedbackPrioritiesSample', 'feedbackDefaultPriority',
      'feedbackSubjectBug', 'feedbackSubjectIdea', 'feedbackSubjectTokens', 'feedbackUrgentText', 'feedbackUrgentLink',
      'feedbackLanguageHint'
    ].forEach(function (id) { el[id] = document.getElementById(id); });

    // The BC top bar's two people on Help & feedback, from the one drawing.
    document.querySelectorAll('[data-people-icon]').forEach(function (slot) {
      var svg = BCBuddy.Shortcuts.peopleSvg(document);
      svg.setAttribute('class', 'nav__icon');
      slot.replaceWith(svg);
    });

    bindLanguage();

    Promise.all([
      BCBuddy.loadSettings(),
      chrome.storage.local.get(page.UI_KEY),
      takeOpenPanel(),
      BCBuddy.readPolicy(),
      // A tab that is gone or locked must not keep the page from opening.
      chrome.tabs.query({}).catch(function () { return []; }),
      page.readInstallType()
    ]).then(function (results) {
      state.settings = results[0];
      state.policy = results[3] || {};
      state.policyUrl = BCBuddy.policyUrl(state.policy);
      state.installType = results[5];
      var stored = results[1] || {};
      var ui = stored[page.UI_KEY] || {};
      // An open BC tab beats the remembered URL, so the previews show the
      // page you came from. Other sites only count when you ask for them.
      var tabUrl = page.pickBrowsingTab(results[4]);
      var fromTab = tabUrl && BCBuddy.parseUrl(tabUrl).isbc;
      state.testUrl = fromTab ? tabUrl : ui.testUrl || page.SAMPLE_URL;
      state.panel = results[2] || ui.panel || 'webclient';
      // The Web client panel used to be called Maximize.
      if (state.panel === 'maximize') state.panel = 'webclient';
      bind();
      page.renderAll();
      if (fromTab && tabUrl !== ui.testUrl) page.saveUi();
    }).catch(function (err) {
      // Otherwise the page stays blank with no clue why.
      page.setStatus(String(err && err.message || err), true);
      throw err;
    });

    chrome.storage.onChanged.addListener(function (changes, area) {
      // IT set, changed or removed the policy while this page was open. The
      // service worker writes the values itself; this only (un)locks.
      if (area === 'managed') {
        BCBuddy.readPolicy().then(function (policy) {
          state.policy = policy || {};
          state.policyUrl = BCBuddy.policyUrl(state.policy);
          if (!state.settings) return;
          page.renderLocks();
          page.renderHosted();
        });
        return;
      }
      // The toolbar icon was clicked while this page was open.
      if (area === 'session' && changes[BCBuddy.OPEN_PANEL_KEY] &&
        changes[BCBuddy.OPEN_PANEL_KEY].newValue) {
        takeOpenPanel().then(function (panel) {
          if (panel && state.settings) goToPanel(panel);
        });
        return;
      }
      if (area !== 'local' || !changes[BCBuddy.STORAGE_KEY]) return;
      var incoming = BCBuddy.normalize(changes[BCBuddy.STORAGE_KEY].newValue);
      // Our own write comes back as an event too. Compare what arrived against
      // what we last sent, rather than swallowing the next event whatever it
      // is: the service worker may write between our save and this callback,
      // and that update must not be the one we discard.
      if (BCBuddy.hash(incoming) === state.lastWriteHash) return;
      state.settings = incoming;
      page.renderAll();
    });
  }

  /* -------------------------------------------------------------- language */

  /**
   * The picker in the header. Until someone picks, it shows the language
   * Chrome chose from the browser's, and nothing is stored, so BC Buddy keeps
   * following the browser. A new choice reloads the page, which is the
   * simplest way to redraw every text; another options page that is open
   * follows through the storage event.
   */
  function bindLanguage() {
    var key = BCBuddy.LANGUAGE_KEY;
    chrome.storage.local.get(key).then(function (stored) {
      el.language.value = BCBuddy.normalizeLanguage(stored && stored[key]) || BCBuddy.currentLanguage();
    });
    el.language.addEventListener('change', function () {
      var lang = BCBuddy.normalizeLanguage(el.language.value);
      if (!lang) return;
      BCBuddy.saveLanguage(lang).then(function () { location.reload(); });
    });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes[key]) return;
      var lang = BCBuddy.normalizeLanguage(changes[key].newValue) || BCBuddy.currentLanguage();
      if (lang !== el.language.value) location.reload();
    });
  }

  /* --------------------------------------------------------------- binding */

  function bind() {
    // A locked field is disabled or read-only, so these checks only matter
    // when a policy arrived between drawing and the change: then the value
    // goes back to what IT set, and the service worker would put it back
    // anyway (enforceLocks()).
    page.AREAS.forEach(function (key) {
      el[key].addEventListener('change', function () {
        if (!page.isLocked(key)) {
          state.settings[key] = el[key].checked;
          page.save();
        }
        page.renderAreas();
      });
    });

    // Saved when the field is left, and only as one valid address: it goes
    // into a mailto: link (see feedbackEmail() in settings.js).
    el.feedbackEmail.addEventListener('input', function () {
      el.feedbackEmail.setCustomValidity('');
    });
    el.feedbackEmail.addEventListener('change', function () {
      if (page.isLocked('feedbackEmail')) {
        page.renderFeedback();
        return;
      }
      page.trimField(el.feedbackEmail);
      var typed = el.feedbackEmail.value;
      var valid = BCBuddy.normalize({ feedbackEmail: typed }).feedbackEmail;
      if (typed && !valid) {
        el.feedbackEmail.setCustomValidity(t('feedbackEmailInvalid'));
        el.feedbackEmail.reportValidity();
        return;
      }
      state.settings.feedbackEmail = valid;
      page.save();
    });

    // Saved when the field is left, and only when every line can be kept.
    el.feedbackPriorities.addEventListener('input', function () {
      el.feedbackPriorities.setCustomValidity('');
      // At most MAX_PRIORITIES lines: what goes past that is cut off as it
      // is typed or pasted, so the list never has to be refused for it.
      var lines = el.feedbackPriorities.value.split(/\r?\n/);
      if (lines.length > BCBuddy.MAX_PRIORITIES) {
        el.feedbackPriorities.value = lines.slice(0, BCBuddy.MAX_PRIORITIES).join('\n');
      }
      el.feedbackPrioritiesSample.hidden = !!el.feedbackPriorities.value || page.isLocked('feedbackPriorities');
    });
    // Load examples: a starting list in the page's language, saved at once.
    el.feedbackPrioritiesSample.addEventListener('click', function (event) {
      if (!event.isTrusted || page.isLocked('feedbackPriorities')) return;
      el.feedbackPriorities.setCustomValidity('');
      page.sampleItems().then(function (items) {
        var settings = state.settings;
        settings.feedbackPriorities = BCBuddy.cleanPriorities(items);
        settings.feedbackDefaultPriority = '';
        page.renderFeedback();
        page.save();
        el.feedbackPriorities.focus();
      });
    });
    el.feedbackPriorities.addEventListener('change', function () {
      if (page.isLocked('feedbackPriorities')) {
        page.renderFeedback();
        return;
      }
      var list = page.readPriorities();
      if (list === undefined) {
        el.feedbackPriorities.setCustomValidity(t('feedbackPrioritiesInvalid',
          [BCBuddy.MAX_PRIORITY_LENGTH]));
        el.feedbackPriorities.reportValidity();
        return;
      }
      page.setPriorities(list);
    });
    el.feedbackDefaultPriority.addEventListener('change', function () {
      if (!page.isLocked('feedbackDefaultPriority')) {
        // The value is the text the box shows; it names the item in any language.
        state.settings.feedbackDefaultPriority = BCBuddy.cleanDefaultPriority(
          el.feedbackDefaultPriority.value, state.settings.feedbackPriorities);
        page.save();
      }
      page.renderFeedback();
    });

    // One line each; empty, or the built-in subject as shown, is stored as
    // '' (see cleanSubject()), so it follows the language and the priorities.
    page.SUBJECT_KEYS.forEach(function (key) {
      var field = el[key];
      field.addEventListener('input', function () { field.setCustomValidity(''); });
      field.addEventListener('change', function () {
        if (page.isLocked(key)) {
          page.renderFeedback();
          return;
        }
        page.trimField(field);
        var typed = field.value === page.defaultSubject(key) ? '' : field.value;
        var valid = BCBuddy.cleanSubject(typed);
        if (typed && !valid) {
          field.setCustomValidity(t('feedbackSubjectInvalid', [BCBuddy.MAX_SUBJECT_LENGTH]));
          field.reportValidity();
          return;
        }
        page.setText(key, valid, BCBuddy.MAX_SUBJECT_LENGTH);
        page.save();
        page.renderFallbackNotes();
        if (!valid) field.value = BCBuddy.localizedText(state.settings[key], [page.lang()]) || page.defaultSubject(key);
      });
    });

    // The notice for the most urgent priority and its link: refused rather
    // than repaired, like the subjects. A link is shown as it is stored.
    page.URGENT_FIELDS.forEach(function (spec) {
      var field = el[spec.setting];
      field.addEventListener('input', function () { field.setCustomValidity(''); });
      field.addEventListener('change', function () {
        if (page.isLocked(spec.setting)) {
          page.renderFeedback();
          return;
        }
        page.trimField(field);
        var typed = field.value;
        var valid = BCBuddy[spec.clean](typed);
        if (typed && !valid) {
          field.setCustomValidity(t(spec.invalid, [BCBuddy.MAX_URGENT_TEXT_LENGTH]));
          field.reportValidity();
          return;
        }
        if (spec.localized) {
          page.setText(spec.setting, valid, BCBuddy.MAX_URGENT_TEXT_LENGTH);
          field.value = BCBuddy.localizedText(state.settings[spec.setting], [page.lang()]);
          page.renderFallbackNotes();
        } else {
          field.value = valid;
          state.settings[spec.setting] = valid;
        }
        page.save();
      });
    });

    el.copyValuesEnabled.addEventListener('change', function () {
      state.settings.copyValues.enabled = el.copyValuesEnabled.checked;
      page.save();
    });

    el.resizePanesEnabled.addEventListener('change', function () {
      state.settings.resizePanes.enabled = el.resizePanesEnabled.checked;
      page.save();
    });

    el.weekNumbersEnabled.addEventListener('change', function () {
      state.settings.weekNumbers.enabled = el.weekNumbersEnabled.checked;
      page.save();
    });

    el.maximizeEnabled.addEventListener('change', function () {
      state.settings.maximize.enabled = el.maximizeEnabled.checked;
      page.save();
    });

    el.pinActionBarEnabled.addEventListener('change', function () {
      state.settings.pinActionBar.enabled = el.pinActionBarEnabled.checked;
      page.save();
    });

    el.hideFactBoxEnabled.addEventListener('change', function () {
      state.settings.hideFactBox.enabled = el.hideFactBoxEnabled.checked;
      page.save();
    });

    el.highlightRowEnabled.addEventListener('change', function () {
      state.settings.highlightRow.enabled = el.highlightRowEnabled.checked;
      page.save();
    });

    el.stripeRowsEnabled.addEventListener('change', function () {
      state.settings.stripeRows.enabled = el.stripeRowsEnabled.checked;
      page.save();
    });

    el.noAnimationsEnabled.addEventListener('change', function () {
      state.settings.noAnimations.enabled = el.noAnimationsEnabled.checked;
      page.save();
    });

    el.styleMarksEnabled.addEventListener('change', function () {
      state.settings.styleMarks.enabled = el.styleMarksEnabled.checked;
      page.save();
    });

    el.hideNotificationsEnabled.addEventListener('change', function () {
      state.settings.hideNotifications.enabled = el.hideNotificationsEnabled.checked;
      page.save();
    });

    [['width', el.dropdownWidth], ['height', el.dropdownHeight]].forEach(function (pair) {
      pair[1].addEventListener('input', function () {
        state.settings.dropdown[pair[0]] = Number(pair[1].value);
        page.renderDropdown();
        page.save();
      });
    });

    el.resetWebClient.addEventListener('click', page.resetWebClient);
    // Changing a setting by hand after a reset: undoing would throw that away.
    el.resetWebClient.closest('section').addEventListener('change', function () {
      page.setResetStatus('');
    });

    el.testUrl.addEventListener('input', function () {
      state.testUrl = el.testUrl.value;
      page.saveUi();
      page.refreshContext();
    });
    el.testUrl.addEventListener('change', function () {
      if (page.trimField(el.testUrl)) el.testUrl.dispatchEvent(new Event('input'));
    });

    el.useCurrentTab.addEventListener('click', function () {
      // The options page is the active tab itself, so look at every other tab.
      chrome.tabs.query({}).then(function (tabs) {
        var url = page.pickBrowsingTab(tabs);
        if (!url) {
          page.setStatus(t('noUsableTab'), true);
          return;
        }
        el.testUrl.value = url;
        el.testUrl.dispatchEvent(new Event('input'));
      });
    });

    el.addRule.addEventListener('click', function () {
      // The test URL is what the user has in mind; reuse it.
      var draft = BCBuddy.draftFromContext(state.ctx);
      var rule = BCBuddy.newRule({
        name: draft.name,
        color: BCBuddy.PALETTE[state.settings.rules.length % BCBuddy.PALETTE.length],
        conditions: draft.conditions,
        styleId: page.defaultStyleId()
      });
      state.settings.rules.push(rule);
      state.expanded[page.expandKey('rule', rule, false)] = true; // a new rule starts expanded
      page.save();
      page.renderRules();
      var cards = el.ruleList.querySelectorAll('.rule');
      var last = cards[cards.length - 1];
      if (last) {
        last.scrollIntoView({ behavior: 'smooth', block: 'center' });
        // Name selected so you can overwrite the suggested name right away.
        last.querySelector('.rule__name').select();
      }
    });

    el.addStyle.addEventListener('click', function () {
      var style = BCBuddy.newStyle({ name: t('newStyleName') });
      state.settings.styles.push(style);
      state.expanded[page.expandKey('style', style, false)] = true;
      page.save();
      page.renderStyles();
      page.renderRules(); // rule dropdowns now include the new style
      var cards = el.styleList.querySelectorAll('.rule');
      var last = cards[cards.length - 1];
      if (last) {
        last.scrollIntoView({ behavior: 'smooth', block: 'center' });
        last.querySelector('.rule__name').select();
      }
    });

    [el.ruleList, el.styleList].forEach(function (list) {
      list.addEventListener('input', page.onRuleInput);
      list.addEventListener('change', page.onRuleInput);
      list.addEventListener('click', page.onRuleClick);
    });
    // Shared rules and styles are read-only, but can still be expanded.
    el.hostedList.addEventListener('click', page.onRuleClick);
    el.hostedStyleList.addEventListener('click', page.onRuleClick);

    el.clearShared.addEventListener('click', page.clearSharedRules);

    bindReorder();
    bindNav();
    page.bindHosted();
    page.bindImportExport();
  }

  /* ------------------------------------------------------------- drag */

  /**
   * Order decides which rule wins, so it must be easy to change: grab a card
   * by its grip and drop it where it belongs. Own rules only; shared rules keep
   * the order from the shared file.
   */
  function bindReorder() {
    var list = el.ruleList;

    // Only the grip starts a drag; otherwise you cannot select text in the header.
    list.addEventListener('mousedown', function (event) {
      var card = event.target.closest('[data-grip]') && event.target.closest('.rule');
      if (card) card.draggable = true;
    });
    // Released without dragging: the card is a normal card again.
    list.addEventListener('mouseup', clearDrag);

    list.addEventListener('dragstart', function (event) {
      var card = event.target.closest('.rule');
      if (!card || !card.draggable) return;
      state.dragIndex = Number(card.dataset.index);
      card.classList.add('rule--dragging');
      event.dataTransfer.effectAllowed = 'move';
      // Without payload some browsers refuse to start the drag.
      event.dataTransfer.setData('text/plain', card.dataset.index);
    });

    list.addEventListener('dragover', function (event) {
      if (state.dragIndex === null) return;
      // The browser only accepts a drop here after preventDefault.
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      var over = event.target.closest('.rule');
      list.querySelectorAll('.rule').forEach(function (card) {
        card.classList.remove('rule--drop-before', 'rule--drop-after');
      });
      if (!over || Number(over.dataset.index) === state.dragIndex) return;
      over.classList.add(dropsAfter(over, event) ? 'rule--drop-after' : 'rule--drop-before');
    });

    list.addEventListener('drop', function (event) {
      if (state.dragIndex === null) return;
      event.preventDefault();
      var from = state.dragIndex;
      var to = dropIndex(event);
      clearDrag();
      if (to === null || to === from) return;
      page.move(state.settings.rules, from, to);
      page.save();
      page.renderRules();
      page.renderParsed(); // a different order may let another rule win
    });

    list.addEventListener('dragend', clearDrag);

    // Without a mouse: focus the grip and move with the arrow keys.
    list.addEventListener('keydown', function (event) {
      if (!event.target.closest('[data-grip]')) return;
      var step = event.key === 'ArrowUp' ? -1 : (event.key === 'ArrowDown' ? 1 : 0);
      if (!step) return;
      event.preventDefault();
      var from = Number(event.target.closest('.rule').dataset.index);
      var to = from + step;
      if (to < 0 || to >= state.settings.rules.length) return;
      page.move(state.settings.rules, from, to);
      page.save();
      page.renderRules();
      page.renderParsed();
      var moved = list.querySelectorAll('.rule')[to];
      if (moved) moved.querySelector('[data-grip]').focus();
    });
  }

  /** If the pointer is in the lower half of the card, the rule belongs below. */
  function dropsAfter(card, event) {
    var box = card.getBoundingClientRect();
    return event.clientY > box.top + box.height / 2;
  }

  /** The list index as it looks without the dragged rule. */
  function dropIndex(event) {
    var over = event.target.closest('.rule');
    if (!over) return null;
    var to = Number(over.dataset.index) + (dropsAfter(over, event) ? 1 : 0);
    return to > state.dragIndex ? to - 1 : to;
  }

  function clearDrag() {
    state.dragIndex = null;
    el.ruleList.querySelectorAll('.rule').forEach(function (card) {
      card.draggable = false;
      card.classList.remove('rule--dragging', 'rule--drop-before', 'rule--drop-after');
    });
  }

  /**
   * Left navigation switches between panels. We remember which was open so the
   * page reopens where you left off.
   */
  function bindNav() {
    // Only the sections: Help is a plain link to the documentation site.
    document.querySelectorAll('.nav__item[data-panel]').forEach(function (button) {
      button.addEventListener('click', function () {
        goToPanel(button.dataset.panel);
      });
    });
    showPanel(state.panel);
  }

  function goToPanel(name) {
    showPanel(name);
    state.panel = name;
    page.saveUi();
  }

  /**
   * The panel the service worker asked for (toolbar icon), or null. It is
   * cleared as it is read, so a later reload shows the last panel again.
   */
  function takeOpenPanel() {
    var session = chrome.storage.session;
    if (!session) return Promise.resolve(null);
    return session.get(BCBuddy.OPEN_PANEL_KEY).then(function (got) {
      var panel = got && got[BCBuddy.OPEN_PANEL_KEY];
      if (!panel) return null;
      return session.remove(BCBuddy.OPEN_PANEL_KEY).then(function () { return panel; });
    }).catch(function () { return null; });
  }

  function showPanel(name) {
    var panels = document.querySelectorAll('.panel');
    var known = false;
    panels.forEach(function (panel) {
      if (panel.dataset.panel === name) known = true;
    });
    if (!known) name = 'webclient';

    panels.forEach(function (panel) {
      panel.hidden = panel.dataset.panel !== name;
    });
    document.querySelectorAll('.nav__item').forEach(function (button) {
      if (button.dataset.panel === name) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });
  }
})();
