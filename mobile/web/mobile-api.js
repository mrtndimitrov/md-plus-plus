'use strict';

// MD++ on Android. The page (src/renderer/app.js) reaches the system through
// window.api: on the desktop that's preload.js and the main process, here it
// is this file, with the native side in MdNativePlugin.java.
//   Files    The system's file picker, so any place Android knows: the phone's
//            storage, Google Drive, OneDrive, ... A file stays writable
//            after a restart (a persisted permission) until its tab closes.
//            "Open with MD++" from other apps arrives here too.
//   Drafts   Android may close the app whenever it's in the background, so
//            unsaved changes are kept as they're typed, and the tabs come
//            back on the next start.
//   Reading  The shared Read aloud core (src/shared/read-aloud.js). Its
//            requests go out natively; the keys are encrypted with a key in
//            the Android Keystore.
//   Theme    Light or dark as Android, or as chosen in MD++: data-theme on
//            <html> (theme.js sets it before the page first shows).
// Not on Android yet: export and print (mobile.css hides their buttons).

/* global Capacitor, readAloudCore */

(() => {
  const Native = Capacitor.registerPlugin('MdNative');
  const App = Capacitor.registerPlugin('App');

  const narrow = matchMedia('(max-width: 599px)');

  // ---------------------------------------------------------------------------
  // Dialogs, in the page: a question with buttons; resolves to the value of the
  // button tapped, or `cancel` (Back, or tapping outside).

  function ask({ message, detail = '', buttons, cancel }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'ask';
      const form = document.createElement('form');
      form.method = 'dialog';
      const title = document.createElement('p');
      title.className = 'ask-message';
      title.textContent = message;
      form.append(title);
      if (detail) {
        const text = document.createElement('p');
        text.className = 'ask-detail';
        text.textContent = detail;
        form.append(text);
      }
      const row = document.createElement('div');
      row.className = 'ask-buttons';
      for (const { label, value, primary } of buttons) {
        const button = document.createElement('button');
        button.type = 'submit';
        button.value = value;
        button.textContent = label;
        if (primary) button.className = 'primary';
        row.append(button);
      }
      form.append(row);
      dialog.append(form);
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close(); // the backdrop
      });
      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve(dialog.returnValue || cancel);
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  // A message with OK. The same one twice at once (several pieces of text
  // failing to be read aloud) shows once.
  const showing = new Set();
  async function tell(message, detail = '') {
    const id = `${message}\n${detail}`;
    if (showing.has(id)) return;
    showing.add(id);
    try {
      await ask({ message, detail, buttons: [{ label: 'OK', value: 'ok', primary: true }], cancel: 'ok' });
    } finally {
      showing.delete(id);
    }
  }

  // As the desktop's IPC handlers: a failure is shown, and the page gets null.
  function handled(fn, failMessage = 'Something went wrong.') {
    return async (...args) => {
      try {
        return await fn(...args);
      } catch (err) {
        await tell(failMessage, err?.message ?? String(err));
        return null;
      }
    };
  }

  // ---------------------------------------------------------------------------
  // Open documents, one per tab, as in the desktop's main process:
  // id -> { id, key, uri, name, location, eol, writable, dirty, untitled }.
  // key names the document's draft; uri is null until it's saved.

  const docs = new Map();
  let nextDocId = 1;
  let activeId = null;

  function createDoc(fields) {
    const doc = { id: nextDocId++, key: crypto.randomUUID(), uri: null, name: null, location: null, eol: '\n', writable: false, dirty: false, untitled: null, ...fields };
    docs.set(doc.id, doc);
    return doc;
  }

  function getDoc(id) {
    const doc = docs.get(id);
    if (!doc) throw new Error('This document is no longer open.');
    return doc;
  }

  const docName = (doc) => doc.name ?? (doc.untitled > 1 ? `Untitled ${doc.untitled}` : 'Untitled');

  function nextUntitledNumber() {
    const taken = new Set([...docs.values()].map((doc) => doc.untitled));
    let n = 1;
    while (taken.has(n)) n += 1;
    return n;
  }

  // filePath is what the page shows for the file: where it is ("Google
  // Drive/notes.md"). Relative images have nothing to resolve against.
  function docInfo(doc, content) {
    const info = { id: doc.id, filePath: doc.uri ? doc.location : null, name: docName(doc), baseUrl: null, eol: doc.eol === '\r\n' ? 'CRLF' : 'LF' };
    if (content !== undefined) info.content = content;
    return info;
  }

  const findOpen = (uri) => [...docs.values()].find((doc) => doc.uri === uri) ?? null;

  // A file as MdNative reads it: { uri, name, location, writable, text }.
  function fromFile(file) {
    let text = file.text ?? '';
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return {
      fields: { uri: file.uri, name: file.name, location: file.location || file.name, writable: Boolean(file.writable), eol: text.includes('\r\n') ? '\r\n' : '\n' },
      content: text.replace(/\r\n/g, '\n'),
    };
  }

  function openFile(file) {
    const open = findOpen(file.uri);
    if (open) return { ...docInfo(open), alreadyOpen: true };
    const { fields, content } = fromFile(file);
    return docInfo(createDoc(fields), content);
  }

  async function openAll(files, failures) {
    const opened = [];
    for (const file of files) {
      if (file.error) failures.push(`${file.name || 'A file'}: ${file.error}`);
      else opened.push(openFile(file));
    }
    return opened;
  }

  async function reportFailures(failures) {
    if (!failures.length) return;
    await tell(failures.length === 1 ? 'The file could not be opened.' : `${failures.length} files could not be opened.`, failures.join('\n'));
  }

  // ---------------------------------------------------------------------------
  // The tabs and their drafts, kept for the next start.

  const SESSION = 'mobile.session';
  let sessionTimer = 0;

  function saveSession() {
    clearTimeout(sessionTimer);
    // After the page has updated its tabs: their order is the order to restore.
    sessionTimer = setTimeout(() => {
      const order = [...document.querySelectorAll('#tabs .tab')].map((tab) => Number(tab.id.replace('tab-', '')));
      const list = [...docs.values()].sort((a, b) => (order.indexOf(a.id) >>> 0) - (order.indexOf(b.id) >>> 0));
      const session = {
        active: docs.get(activeId)?.key ?? null,
        docs: list.map(({ key, uri, name, location, eol, writable, dirty, untitled }) => ({ key, uri, name, location, eol, writable, dirty, untitled })),
      };
      try {
        localStorage.setItem(SESSION, JSON.stringify(session));
      } catch {
        /* full: the tabs just won't come back */
      }
    }, 0);
  }

  const pendingDrafts = new Set();
  let draftTimer = 0;

  async function flushDrafts() {
    clearTimeout(draftTimer);
    const ids = [...pendingDrafts];
    pendingDrafts.clear();
    for (const id of ids) {
      const doc = docs.get(id);
      const editor = document.getElementById(`editor-${id}`);
      if (!doc || !editor) continue;
      if (doc.dirty) await Native.saveDraft({ key: doc.key, text: editor.value }).catch(() => {});
      else await Native.deleteDraft({ key: doc.key }).catch(() => {});
    }
    saveSession();
  }

  function draftChanged(id) {
    pendingDrafts.add(id);
    clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDrafts, 800);
  }

  // Every keystroke in an editor (textarea#editor-<id>).
  document.addEventListener(
    'input',
    (event) => {
      const match = /^editor-(\d+)$/.exec(event.target?.id ?? '');
      if (match && docs.has(Number(match[1]))) draftChanged(Number(match[1]));
    },
    true,
  );
  // Leaving the app (another app, the home screen, the screen off): write now.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushDrafts();
  });

  // The last session's tabs, given to the page as "restore:<n>" with the
  // files sent from other apps; openPaths brings each back.
  let restoring = [];
  let restoreActive = null;

  async function restore(entry, failures) {
    const draft = entry.dirty && entry.key ? (await Native.loadDraft({ key: entry.key }).catch(() => ({}))).text ?? null : null;
    if (entry.uri) {
      const file = await Native.readFile({ uri: entry.uri });
      if (!file.error) {
        const { fields, content } = fromFile(file);
        const doc = createDoc({ ...fields, key: entry.key });
        return draft === null ? docInfo(doc, content) : { ...docInfo(doc, content), draft };
      }
      if (draft === null) {
        failures.push(`${entry.name}: ${file.error}`);
        return null;
      }
      // The file can't be read any more: its unsaved changes come back in a
      // new document, to be saved somewhere else.
      failures.push(`${entry.name}: ${file.error} Your unsaved changes are in a new document.`);
    }
    if (draft === null) return null; // an empty Untitled isn't worth bringing back
    const doc = createDoc({ key: entry.key, untitled: nextUntitledNumber() });
    return { ...docInfo(doc, ''), draft };
  }

  // ---------------------------------------------------------------------------
  // Saving

  async function write(doc, uri, content) {
    const other = findOpen(uri);
    if (other && other !== doc) {
      throw new Error(`"${other.name}" is open in another tab. Close that tab first, or save under a different name.`);
    }
    const text = doc.eol === '\n' ? content : content.replace(/\n/g, doc.eol);
    const result = await Native.writeFile({ uri, text });
    if (result.error) throw new Error(result.error);
    Object.assign(doc, { uri, name: result.name || doc.name, location: result.location || doc.location, writable: true, untitled: null, dirty: false });
    pendingDrafts.delete(doc.id);
    Native.deleteDraft({ key: doc.key }).catch(() => {});
    saveSession();
    return docInfo(doc);
  }

  async function saveAs(doc, content) {
    const suggested = doc.name ?? `${docName(doc)}.md`;
    const file = await Native.createFile({ name: suggested });
    if (file.cancelled) return null;
    if (file.error) throw new Error(file.error);
    const previous = doc.uri;
    const info = await write(doc, file.uri, content);
    if (previous && previous !== file.uri && !findOpen(previous)) Native.releaseFile({ uri: previous }).catch(() => {});
    return info;
  }

  // ---------------------------------------------------------------------------
  // Reading aloud: the shared core, its settings in localStorage with the
  // keys sealed by the Keystore, its requests made natively.

  const base64ToBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  // fetch() as the core expects it. A failed connection rejects as Node's
  // does, with the reason's code in err.cause.
  async function nativeFetch(url, init = {}) {
    const { signal } = init;
    if (signal?.aborted) throw signal.reason;
    const request = Native.http({
      url: String(url),
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      body: typeof init.body === 'string' ? init.body : null,
    });
    const aborted = signal
      ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
      : null;
    const result = await (aborted ? Promise.race([request, aborted]) : request);
    if (result.error) throw new TypeError('fetch failed', { cause: { code: result.code, message: result.error } });
    const empty = [204, 205, 304].includes(result.status);
    return new Response(empty ? null : base64ToBytes(result.body ?? ''), { status: result.status, headers: result.headers ?? {} });
  }

  const STORE = 'readAloud';
  const reader = readAloudCore.createReadAloud({
    settingsName: 'Read aloud settings',
    async load() {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      for (const section of readAloudCore.SECTIONS) {
        const key = saved[section]?.key;
        if (!key || typeof key !== 'object') continue;
        const opened = await Native.unseal({ data: String(key.sealed) }).catch(() => ({}));
        saved[section].key = opened.text ?? ''; // sealed on another phone (a backup)
      }
      return { values: saved, migrated: false };
    },
    async save(values) {
      for (const section of readAloudCore.SECTIONS) {
        const key = values[section]?.key;
        if (key) values[section].key = { sealed: (await Native.seal({ text: key })).data };
      }
      localStorage.setItem(STORE, JSON.stringify(values));
    },
    fetch: nativeFetch,
  });

  // ---------------------------------------------------------------------------
  // Theme: 'system' (as Android), 'light' or 'dark', in localStorage (read
  // early by theme.js). A chosen one is data-theme on <html>, for styles.css.

  const androidDark = matchMedia('(prefers-color-scheme: dark)');

  function isDark() {
    const chosen = document.documentElement.dataset.theme;
    return chosen ? chosen === 'dark' : androidDark.matches;
  }

  // The other one of light and dark; back to "as Android" when that is what
  // Android shows (as on the desktop, main.js).
  function toggleTheme() {
    const dark = !isDark();
    const theme = dark === androidDark.matches ? 'system' : dark ? 'dark' : 'light';
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* this time only */
    }
    return theme;
  }

  // ---------------------------------------------------------------------------
  // The More menu (⋮): the commands the toolbar has no room for on a phone.

  let onMenu = () => {};
  let onOpenPaths = () => {};

  const MENU = [
    ['new', 'New'],
    ['open', 'Open…'],
    ['save', 'Save'],
    ['save-as', 'Save as…'],
    null,
    ['read-settings', 'Read aloud settings…'],
    null,
    ['close-tab', 'Close tab'],
    ['close-all', 'Close all tabs'],
    null,
    ['theme:toggle', 'Dark theme'], // or Light theme (openMenu)
  ];

  const more = document.createElement('button');
  more.type = 'button';
  more.id = 'btn-more';
  more.className = 'icon-button';
  more.title = 'More';
  more.setAttribute('aria-label', 'More');
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.innerHTML =
    '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="3.25" r="1.1" /><circle cx="8" cy="8" r="1.1" /><circle cx="8" cy="12.75" r="1.1" /></svg>';
  document.querySelector('.file-actions').append(more);

  const menu = document.createElement('div');
  menu.className = 'mobile-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  for (const item of MENU) {
    if (!item) {
      menu.append(Object.assign(document.createElement('hr'), { role: 'separator' }));
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.dataset.command = item[0];
    button.textContent = item[1];
    menu.append(button);
  }
  document.body.append(menu);

  function openMenu() {
    menu.querySelector('[data-command="theme:toggle"]').textContent = isDark() ? 'Light theme' : 'Dark theme';
    const box = more.getBoundingClientRect();
    menu.style.top = `${Math.round(box.bottom + 4)}px`;
    menu.style.left = `${Math.max(8, Math.round(box.left))}px`;
    menu.hidden = false;
    more.setAttribute('aria-expanded', 'true');
  }

  function closeMenu() {
    menu.hidden = true;
    more.setAttribute('aria-expanded', 'false');
  }

  more.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  document.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !menu.contains(event.target) && !more.contains(event.target)) closeMenu();
  });
  menu.addEventListener('click', (event) => {
    const command = event.target.closest('[data-command]')?.dataset.command;
    if (!command) return;
    closeMenu();
    onMenu(command);
    if (command === 'new' && narrow.matches) onMenu('view:editor'); // somewhere to type
  });

  // Back: closes what's open (a dialog, the menu), then goes from the editor
  // to the preview, then leaves the app (it keeps the tabs and drafts).
  App.addListener('backButton', () => {
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (dialog) dialog.close();
    else if (!menu.hidden) closeMenu();
    else if (narrow.matches && document.getElementById('workspace').dataset.view === 'editor') onMenu('view:preview');
    else {
      flushDrafts();
      App.minimizeApp();
    }
  });

  // Files sent from other apps while MD++ is running ("Open with", "Share").
  Native.addListener('openFiles', ({ uris }) => {
    if (Array.isArray(uris) && uris.length) onOpenPaths(uris);
  });

  // ---------------------------------------------------------------------------
  // window.api, as preload.js gives it on the desktop.

  window.api = {
    ready: async () => {
      docs.clear();
      activeId = null;
      let session = null;
      try {
        session = JSON.parse(localStorage.getItem(SESSION) ?? 'null');
      } catch {
        /* none */
      }
      restoring = Array.isArray(session?.docs) ? session.docs : [];
      restoreActive = session?.active ?? null;
      const { uris = [] } = await Native.takeIntent().catch(() => ({}));
      return [...restoring.map((_, i) => `restore:${i}`), ...uris];
    },

    openDialog: handled(async () => {
      const { files = [] } = await Native.pickFiles();
      const failures = [];
      const opened = await openAll(files, failures);
      await reportFailures(failures);
      return opened;
    }, 'The file could not be opened.'),

    openPaths: handled(async (targets) => {
      const failures = [];
      const opened = [];
      let reopened = false;
      for (const target of Array.isArray(targets) ? targets : []) {
        const restoreIndex = /^restore:(\d+)$/.exec(String(target))?.[1];
        if (restoreIndex !== undefined) {
          const entry = restoring[Number(restoreIndex)];
          const info = entry && (await restore(entry, failures));
          if (info) opened.push(info);
          reopened = true;
        } else if (/^content:/.test(String(target))) {
          const file = await Native.readFile({ uri: String(target) });
          opened.push(...(await openAll([file], failures)));
        }
      }
      // The tab that was on screen last time comes back on screen (after the
      // page has added the tabs).
      const active = reopened && [...docs.values()].find((doc) => doc.key === restoreActive);
      if (active) setTimeout(() => document.getElementById(`tab-${active.id}`)?.click(), 0);
      if (reopened) restoring = [];
      reportFailures(failures);
      return opened;
    }, 'The file could not be opened.'),

    save: handled(async (id, content) => {
      if (typeof content !== 'string') return null;
      const doc = getDoc(id);
      return doc.uri && doc.writable ? write(doc, doc.uri, content) : saveAs(doc, content);
    }, 'The file could not be saved.'),

    saveAs: handled(async (id, content) => (typeof content === 'string' ? saveAs(getDoc(id), content) : null), 'The file could not be saved.'),

    newDocument: async () => docInfo(createDoc({ untitled: nextUntitledNumber() }), ''),

    confirmUnsaved: async (ids) => {
      const names = (Array.isArray(ids) ? ids : []).map((id) => docName(getDoc(id)));
      if (names.length === 0) return 'discard';
      const several = names.length > 1;
      return ask({
        message: several ? `Save changes to ${names.length} documents?` : `Save changes to ${names[0]}?`,
        detail: several ? `${names.join('\n')}\n\nYour changes will be lost if you don't save them.` : "Your changes will be lost if you don't save them.",
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: "Don't save", value: 'discard' },
          { label: several ? 'Save all' : 'Save', value: 'save', primary: true },
        ],
        cancel: 'cancel',
      });
    },

    toggleTheme: async () => toggleTheme(),

    // Not on Android yet; their buttons are hidden.
    exportDocument: async () => null,
    print: async () => null,
    showExportMenu: () => {},
    revealExport: () => {},

    speak: handled((text, options) => reader.speak(text, options), "The document couldn't be read aloud."),
    stopSpeaking: () => reader.stop(),
    readAloudSettings: () => reader.describe(),
    updateReadAloudSettings: handled((patch) => reader.update(patch), "The settings couldn't be saved."),
    checkReadingService: () => reader.check(),

    activateDocument: (id) => {
      if (!docs.has(id)) return;
      activeId = id;
      saveSession();
    },
    closeDocument: (id) => {
      const doc = docs.get(id);
      if (!doc) return;
      docs.delete(id);
      pendingDrafts.delete(id);
      if (activeId === id) activeId = null;
      Native.deleteDraft({ key: doc.key }).catch(() => {});
      if (doc.uri && !findOpen(doc.uri)) Native.releaseFile({ uri: doc.uri }).catch(() => {});
      saveSession();
    },
    setDirty: (id, dirty) => {
      const doc = docs.get(id);
      if (!doc) return;
      doc.dirty = Boolean(dirty);
      draftChanged(id); // kept when dirty, dropped when not
    },
    setViewMode: () => {},
    closeWindow: () => App.minimizeApp(),
    openExternal: (url) => {
      try {
        if (['http:', 'https:', 'mailto:'].includes(new URL(url).protocol)) Native.openUrl({ url });
      } catch {
        /* not a URL */
      }
    },
    pathForFile: () => null, // no drag and drop of files on Android

    onMenu: (callback) => {
      onMenu = callback;
      return () => {};
    },
    onOpenPaths: (callback) => {
      onOpenPaths = callback;
      return () => {};
    },
    onRequestClose: () => () => {},

    // Not on Android: watching files for changes made elsewhere (and zoom,
    // whose buttons are hidden: phones zoom text in their own settings).
    confirmReload: async () => 'stale',
    onDiskChange: () => () => {},
    onDiskPresence: () => () => {},
  };
})();
