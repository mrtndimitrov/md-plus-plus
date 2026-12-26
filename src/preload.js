'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, ...args) => callback(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// The only bridge between the page and the system. File contents go to the
// main process; it owns dialogs, paths and disk access. Documents (tabs) are
// referred to by the id the main process gave them.
contextBridge.exposeInMainWorld('api', {
  // Call once on load: resets the tab list and returns files waiting to open.
  ready: () => ipcRenderer.invoke('app:ready'),
  // Then: the files open last time, opened again: { opened, active (id),
  // missing (names of those that couldn't be) }.
  restoreSession: () => ipcRenderer.invoke('session:restore'),
  // The tabs' order (document ids), to open them in next time.
  setTabOrder: (ids) => ipcRenderer.send('doc:tab-order', ids),

  openDialog: () => ipcRenderer.invoke('file:open-dialog'),
  openPaths: (pathsOrFileUrls) => ipcRenderer.invoke('file:open-paths', pathsOrFileUrls),
  save: (id, content) => ipcRenderer.invoke('file:save', id, content),
  saveAs: (id, content) => ipcRenderer.invoke('file:save-as', id, content),
  newDocument: () => ipcRenderer.invoke('doc:new'),
  confirmUnsaved: (ids) => ipcRenderer.invoke('doc:confirm-unsaved', ids),
  // A file changed by another program: 'reload', 'keep', or 'stale' (changed again, or saved over).
  confirmReload: (id, digest) => ipcRenderer.invoke('doc:confirm-reload', id, digest),
  exportDocument: (id, format, payload) => ipcRenderer.invoke('export:run', id, format, payload),
  print: () => ipcRenderer.invoke('doc:print'),
  // Read aloud: MP3 for a piece of text ({ audio, speed it was made at }), or
  // null. options: { speed, script (the piece's alphabet, which picks the
  // language or voice) }.
  speak: (text, options) => ipcRenderer.invoke('tts:speak', text, options),
  stopSpeaking: () => ipcRenderer.send('tts:stop'),
  // Read Aloud Settings: { settings, providers, languages, models, defaults }.
  readAloudSettings: () => ipcRenderer.invoke('tts:settings'),
  updateReadAloudSettings: (patch) => ipcRenderer.invoke('tts:update-settings', patch),
  // { provider, good, text, lists }: can the chosen service be reached?
  checkReadingService: () => ipcRenderer.invoke('tts:check'),
  // Summaries. summarize(runId, text, { name, part, instructions }) resolves
  // to { ok, text, model, label, note, plan, stamp, textStamp } or
  // { ok: false, error, action, cancelled };
  // on the way, the pieces come through onSummaryDelta(runId, text), and
  // onSummaryRestart(runId) says to forget those so far.
  summarize: (runId, text, options) => ipcRenderer.invoke('summary:run', runId, text, options),
  stopSummary: (runId) => ipcRenderer.send('summary:stop', runId), // no number: every run
  // A document's kept instructions and last summary, by its path:
  // keptSummary(path) -> { instructions, summary }; keepSummary(path, patch).
  keptSummary: (filePath) => ipcRenderer.invoke('summary:kept', filePath),
  keepSummary: (filePath, patch) => ipcRenderer.invoke('summary:keep', filePath, patch),
  // { stamp, textStamp } of a summary of text made now, to compare with a kept one's.
  summaryStamp: (text, options) => ipcRenderer.invoke('summary:stamp', text, options),
  onSummaryDelta: (callback) => subscribe('summary:delta', callback),
  onSummaryRestart: (callback) => subscribe('summary:restart', callback),
  // Summary Settings: { settings, providers, auths, lengths, chatgpt (the
  // sign-in), claude (the Console sign-in), usageUrl }.
  summarySettings: () => ipcRenderer.invoke('summary:settings'),
  updateSummarySettings: (patch) => ipcRenderer.invoke('summary:update-settings', patch),
  // { provider, good, text, lists }: can the chosen model be reached?
  checkSummaryService: () => ipcRenderer.invoke('summary:check'),
  // 'chatgpt' (the browser; resolves when done) or 'claude' (a console window).
  summarySignIn: (provider, options) => ipcRenderer.invoke('summary:sign-in', provider, options),
  cancelSummarySignIn: () => ipcRenderer.send('summary:cancel-sign-in'),
  summarySignOut: (provider) => ipcRenderer.invoke('summary:sign-out', provider),
  // "You're using your ChatGPT plan" has been shown.
  summaryWelcomed: () => ipcRenderer.send('summary:welcomed'),
  // Updates: the newer version to tell about, or null; and when that changes.
  updateNotice: () => ipcRenderer.invoke('update:notice'),
  onUpdate: (callback) => subscribe('update:available', callback),
  getUpdate: () => ipcRenderer.send('update:get'), // its download page, in the browser
  skipUpdate: (version) => ipcRenderer.send('update:skip', version),
  // The theme button: dark if the app is light, light if it is dark. Returns
  // the choice: 'system' (back to what Windows shows), 'light' or 'dark'.
  toggleTheme: () => ipcRenderer.invoke('theme:toggle'),
  showExportMenu: (x, y) => ipcRenderer.send('export:menu', x, y),
  // The right-click menu at (x, y): { items, disabled, link } (app.js,
  // menuOf). Its commands come back through onMenu.
  showContextMenu: (x, y, menu) => ipcRenderer.send('context:menu', x, y, menu),
  revealExport: () => ipcRenderer.send('export:reveal'),

  activateDocument: (id) => ipcRenderer.send('doc:activate', id),
  closeDocument: (id) => ipcRenderer.send('doc:close', id),
  setDirty: (id, dirty) => ipcRenderer.send('doc:set-dirty', id, Boolean(dirty)),
  setViewMode: (mode) => ipcRenderer.send('view:changed', mode),
  closeWindow: () => ipcRenderer.send('window:close'),
  openExternal: (url) => ipcRenderer.send('shell:open-external', url),

  // Real path of a file dropped onto the window.
  pathForFile: (file) => webUtils.getPathForFile(file),

  onMenu: (callback) => subscribe('menu', callback),
  onOpenPaths: (callback) => subscribe('app:open-paths', callback),
  onRequestClose: (callback) => subscribe('app:request-close', callback),
  // An open file changed on disk: { id, content, eol, digest, ... }.
  onDiskChange: (callback) => subscribe('doc:changed-on-disk', callback),
  // An open file went missing (false) or came back (true).
  onDiskPresence: (callback) => subscribe('doc:disk-presence', callback),
});
