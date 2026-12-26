'use strict';

// `api` is the global exposed by preload.js (contextBridge). It can't be
// redeclared here: `const api = window.api` throws "already been declared".
/* global api, marked, DOMPurify, hljs, katex, mathSyntax */

const els = {
  workspace: document.getElementById('workspace'),
  editorPane: document.getElementById('editor-pane'),
  previewPane: document.getElementById('preview-pane'),
  splitter: document.getElementById('splitter'),
  preview: document.getElementById('preview'),
  toolbar: document.querySelector('.toolbar'),
  tabs: document.getElementById('tabs'),
  tabsLeft: document.getElementById('tabs-left'),
  tabsRight: document.getElementById('tabs-right'),
  tabTemplate: document.getElementById('tab-template'),
  statusPath: document.getElementById('status-path'),
  statusMessage: document.getElementById('status-message'),
  statusAction: document.getElementById('status-action'),
  exportButton: document.getElementById('btn-export'),
  fileActions: document.querySelector('.file-actions'),
  readButton: document.getElementById('btn-read'),
  readingSpeed: document.getElementById('reading-speed'),
  settings: document.getElementById('read-settings'),
  setSpeed: document.getElementById('set-speed'),
  setFields: [...document.querySelectorAll('#read-settings [data-setting]')],
  setProviders: [...document.querySelectorAll('#read-settings section[data-provider]')],
  setStatus: document.getElementById('set-status'),
  setCheck: document.getElementById('set-check'),
  summarizeButton: document.getElementById('btn-summarize'),
  summaryPanel: document.getElementById('summary-panel'),
  summarySource: document.getElementById('summary-source'),
  summaryBody: document.querySelector('#summary-panel .summary-body'),
  summaryText: document.getElementById('summary-text'),
  summaryStatus: document.getElementById('summary-status'),
  summaryPlan: document.getElementById('summary-plan'),
  summaryAgain: document.getElementById('summary-again'),
  summaryRead: document.getElementById('summary-read'),
  summaryCopy: document.getElementById('summary-copy'),
  summaryResizer: document.getElementById('summary-resizer'),
  summaryOpen: document.getElementById('summary-open'),
  summaryClose: document.getElementById('summary-close'),
  summarySettingsButton: document.getElementById('summary-settings-button'),
  summaryInstructions: document.getElementById('summary-instructions'),
  summaryInstructionsText: document.getElementById('summary-instructions-text'),
  summaryInstructionsPreview: document.getElementById('summary-instructions-preview'),
  sumDialog: document.getElementById('summary-settings'),
  sumFields: [...document.querySelectorAll('#summary-settings [data-summary]')],
  sumProviders: [...document.querySelectorAll('#summary-settings [data-summary-provider]')],
  sumAuths: [...document.querySelectorAll('#summary-settings [data-summary-auth]')],
  sumStatus: document.getElementById('sum-status'),
  sumCheck: document.getElementById('sum-check'),
  sumPromptDefault: document.getElementById('sum-prompt-default'),
  sumPromptExample: document.getElementById('sum-prompt-example'),
  chatgptAccount: document.getElementById('sum-chatgpt-account'),
  chatgptSignIn: document.getElementById('sum-chatgpt-sign-in'),
  chatgptCancel: document.getElementById('sum-chatgpt-cancel'),
  chatgptSignOut: document.getElementById('sum-chatgpt-sign-out'),
  chatgptAnother: document.getElementById('sum-chatgpt-another'),
  chatgptWelcome: document.getElementById('chatgpt-welcome'),
  claudeAccount: document.getElementById('sum-claude-account'),
  claudeSignIn: document.getElementById('sum-claude-sign-in'),
  statusReading: document.getElementById('status-reading'),
  readingText: document.getElementById('reading-text'),
  readingPause: document.getElementById('reading-pause'),
  readingStop: document.getElementById('reading-stop'),
  statusWords: document.getElementById('status-words'),
  statusChars: document.getElementById('status-chars'),
  statusEol: document.getElementById('status-eol'),
  viewButtons: document.querySelectorAll('.view-switch [data-view]'), // not #workspace, which has data-view too
  zoomOut: document.getElementById('zoom-out'),
  zoomLevel: document.getElementById('zoom-level'),
  zoomIn: document.getElementById('zoom-in'),
  themeButton: document.getElementById('btn-theme'),
  findBar: document.getElementById('find-bar'),
  findExpand: document.getElementById('find-expand'),
  findText: document.getElementById('find-text'),
  findCase: document.getElementById('find-case'),
  findWord: document.getElementById('find-word'),
  findRegex: document.getElementById('find-regex'),
  findCount: document.getElementById('find-count'),
  findPrevious: document.getElementById('find-previous'),
  findNext: document.getElementById('find-next'),
  findClose: document.getElementById('find-close'),
  findReplaceRow: document.getElementById('find-replace-row'),
  findReplacement: document.getElementById('find-replacement'),
  findReplaceOne: document.getElementById('find-replace-one'),
  findReplaceAll: document.getElementById('find-replace-all'),
};

const VIEW_MODES = ['editor', 'split', 'preview'];
const INDENT = '  ';
const MARKDOWN_PATH = /\.(md|markdown|mdown|mkd|mkdn)$/i;
const numberFormat = new Intl.NumberFormat();

const state = { view: 'split' };

// Open documents in tab order, and the one on screen. Each has its own
// textarea (so its own undo history, selection and scroll position):
// { id, name, filePath, baseUrl, eol, savedContent, dirty, editor, tab, ... }
// savedContent is the text as it is on disk; missing: the file has gone from
// there (deleted or moved by another program), so the tab counts as unsaved.
const docs = [];
let active = null;

// ---------------------------------------------------------------------------
// Preview rendering

// Fenced code with a language hljs knows (```js, ```python, ...) is highlighted;
// unlabelled or unknown blocks stay plain, as on GitHub. The same HTML feeds the
// HTML and PDF exports; Word export highlights separately (src/export/code.js).
const MAX_HIGHLIGHT_CHARS = 200_000; // past this, a block costs too much per keystroke
const highlightCache = new Map(); // only edited blocks get re-highlighted

function highlightCode(text, language) {
  const key = `${language}\n${text}`;
  let html = highlightCache.get(key);
  if (html === undefined) {
    html = hljs.highlight(text, { language, ignoreIllegals: true }).value;
    if (highlightCache.size >= 500) highlightCache.clear();
    highlightCache.set(key, html);
  }
  return html;
}

marked.use({
  gfm: true,
  extensions: mathSyntax.extensions, // $…$ and $$…$$ (src/shared/math-syntax.js)
  renderer: {
    code({ text, lang }) {
      const language = lang?.match(/^\S*/)[0];
      if (language === 'math' && text.trim()) return `${mathSyntax.placeholder(text.trim(), true)}\n`;
      if (!language || !hljs.getLanguage(language) || text.length > MAX_HIGHLIGHT_CHARS) {
        return false; // marked's default rendering
      }
      // `language` is a name hljs knows, so it's safe inside the attribute.
      const code = highlightCode(text.replace(/\n$/, ''), language);
      return `<pre><code class="language-${language}">${code}\n</code></pre>\n`;
    },
  },
});

const HAS_SCHEME = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i;

// Relative image/media paths are relative to the Markdown file, not the app.
function resolveRelativeMedia(root, baseUrl) {
  if (!baseUrl) return;
  for (const el of root.querySelectorAll('img[src], video[src], audio[src], source[src]')) {
    const src = el.getAttribute('src');
    if (!src || HAS_SCHEME.test(src)) continue;
    try {
      el.setAttribute('src', new URL(src, baseUrl).href);
    } catch {
      /* leave unresolvable paths alone */
    }
  }
}

// Formulas: the Markdown leaves placeholders (class "math", the TeX in
// data-tex) and KaTeX fills them in after sanitizing. KaTeX's markup is its
// own (trust is off, so no links or classes from the TeX); a formula with a
// mistake shows its TeX in red, the error as its tooltip.
const mathCache = new Map(); // only edited formulas get typeset again

function mathHtml(tex, display) {
  const key = `${display ? 'D' : 'I'}${tex}`;
  let html = mathCache.get(key);
  if (html === undefined) {
    html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' });
    if (mathCache.size >= 500) mathCache.clear();
    mathCache.set(key, html);
  }
  return html;
}

function typesetMath(root) {
  for (const el of root.querySelectorAll('.math[data-tex]')) {
    try {
      el.innerHTML = mathHtml(el.dataset.tex, el.classList.contains('math-display'));
    } catch {
      /* the placeholder keeps the TeX as text */
    }
  }
}

/**
 * The document as the preview shows it: sanitized, formulas typeset, image
 * paths as written. With mapSource, its blocks also say where in the Markdown
 * they come from (sourceMappedHtml).
 */
function renderMarkdown(markdown, { mapSource = false } = {}) {
  const html = mapSource ? sourceMappedHtml(markdown) : marked.parse(markdown);
  // Sanitize into a detached fragment so nothing loads before paths are fixed.
  const fragment = DOMPurify.sanitize(html, { RETURN_DOM_FRAGMENT: true });
  typesetMath(fragment);
  return fragment;
}

// The HTML of the Markdown with each top-level block's first tag saying where
// the block's Markdown starts and ends: data-source and data-source-end,
// offsets in the editor's text. Scrolling and double-clicks go from one pane to
// the other by them. The blocks are rendered one at a time, as marked.parse
// renders them too; their raw texts, end to end, are the Markdown (the lexer
// only turns \r\n into \n, and a textarea's text has none).
const FIRST_TAG = /^<[a-z][a-z\d-]*/i;

function sourceMappedHtml(markdown) {
  let html = '';
  let offset = 0;
  for (const token of marked.lexer(markdown)) {
    let start = offset;
    if (!markdown.startsWith(token.raw, offset)) {
      const found = markdown.indexOf(token.raw, offset);
      if (found >= 0) start = found;
    }
    const end = start + token.raw.length;
    offset = end;
    html += marked.parser([token]).replace(FIRST_TAG, (tag) => `${tag} data-source="${start}" data-source-end="${end}"`);
  }
  return html;
}

// What the preview shows: { doc, source }.
let rendered = null;

function render() {
  clearTimeout(renderTimer);
  if (!active) return;
  const source = active.editor.value;
  const fragment = renderMarkdown(source, { mapSource: true });
  resolveRelativeMedia(fragment, active.baseUrl);
  els.preview.replaceChildren(fragment);
  rendered = { doc: active, source };
  scrollMap = null;
  updateStats(source);
  syncScroll();
  if (reading) markReadingPlace(); // the new preview loses the tint
  if (find.open) refreshFind(); // and the marks of Find
}

// The preview as the editor's text is now (it waits a moment after keystrokes).
function renderIfStale() {
  if (rendered?.doc !== active || rendered.source !== active.editor.value) render();
}

let renderTimer = 0;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, active.editor.value.length > 100_000 ? 250 : 40);
}

function updateStats(text) {
  const words = text.match(/\S+/g)?.length ?? 0;
  els.statusWords.textContent = `${numberFormat.format(words)} ${words === 1 ? 'word' : 'words'}`;
  els.statusChars.textContent = `${numberFormat.format(text.length)} ${text.length === 1 ? 'character' : 'characters'}`;
}

// ---------------------------------------------------------------------------
// Editor and preview side by side (Split): scrolling one scrolls the other to
// the same place, and a double-click in the preview puts the caret there in
// the Markdown.

// The pane being moved, which the other follows: 'editor' or 'preview', the
// one last scrolled with the wheel, clicked, touched or typed in. The other
// one's scrolling (when it follows, or the preview follows a reading) leads
// nothing.
let scrollLead = 'editor';

// Places that line up, as scrollTop pairs { editor, preview } in order: the
// tops, each preview block's top and the line its Markdown starts on, and the
// ends. Between them both panes move in proportion. Measured again when the
// document or the layout changes: { key, points }.
let scrollMap = null;

function scrollMapKey() {
  const { editor } = active;
  const pane = els.previewPane;
  return [
    active.id,
    editor.clientWidth,
    editor.clientHeight,
    editor.scrollHeight,
    pane.clientWidth,
    pane.clientHeight,
    pane.scrollHeight,
  ].join();
}

function measureScrollMap() {
  const { editor } = active;
  const pane = els.previewPane;
  const end = { editor: editor.scrollHeight - editor.clientHeight, preview: pane.scrollHeight - pane.clientHeight };
  const blocks = [];
  for (const el of els.preview.querySelectorAll('[data-source]')) {
    const offset = Number(el.dataset.source);
    if (offset > (blocks.at(-1)?.offset ?? -1)) blocks.push({ el, offset });
  }
  const lines = editorTops(editor, blocks.map((block) => block.offset));
  const paneTop = pane.getBoundingClientRect().top + pane.clientTop - pane.scrollTop;
  const points = [{ editor: 0, preview: 0 }];
  blocks.forEach(({ el }, i) => {
    const point = { editor: lines[i], preview: el.getBoundingClientRect().top - paneTop };
    const last = points.at(-1);
    // Each further down in both panes (a hidden block isn't), and short of the
    // ends: those line up with each other.
    if (point.editor > last.editor && point.preview > last.preview && point.editor < end.editor && point.preview < end.preview) {
      points.push(point);
    }
  });
  if (end.editor > 0 && end.preview > 0) points.push(end);
  return points;
}

// The scrollTop in pane `to` that shows what `from` shows at scrollTop `value`.
function mapScroll(points, from, to, value) {
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (points[middle][from] <= value) low = middle;
    else high = middle - 1;
  }
  const a = points[low];
  const b = points[low + 1];
  if (!b) return a[to];
  return a[to] + ((value - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
}

// Brings the other pane to the place the lead one shows.
function syncScroll(lead = scrollLead) {
  if (state.view !== 'split' || !active) return;
  const key = scrollMapKey();
  if (scrollMap?.key !== key) scrollMap = { key, points: measureScrollMap() };
  const panes = { editor: active.editor, preview: els.previewPane };
  const follower = lead === 'editor' ? 'preview' : 'editor';
  panes[follower].scrollTop = mapScroll(scrollMap.points, lead, follower, panes[lead].scrollTop);
}

// Where offsets (in order) of the editor's text are, as the editor's
// scrollTop with that line at the top: measured in a hidden copy of the
// editor, wrapping its lines as it does.
const MIRRORED_STYLES = [
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontStretch',
  'fontFeatureSettings',
  'fontVariationSettings',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
  'textIndent',
  'whiteSpace',
  'wordBreak',
  'overflowWrap',
  'direction',
];
let mirror = null;

function editorTops(editor, offsets) {
  if (!mirror) {
    mirror = document.createElement('div');
    mirror.className = 'editor-mirror';
    mirror.setAttribute('aria-hidden', 'true');
    document.body.append(mirror);
  }
  const style = getComputedStyle(editor);
  for (const name of MIRRORED_STYLES) mirror.style[name] = style[name];
  mirror.style.width = `${editor.clientWidth}px`; // without the scroll bar
  const text = editor.value;
  const markers = offsets.map(() => document.createElement('span'));
  const parts = [];
  let from = 0;
  offsets.forEach((offset, i) => {
    parts.push(text.slice(from, offset), markers[i]);
    from = offset;
  });
  parts.push(text.slice(from));
  mirror.replaceChildren(...parts);
  const tops = markers.map((marker) => marker.offsetTop);
  mirror.replaceChildren();
  return tops;
}

// Where in the Markdown a point of the preview is (an offset in the editor's
// text), or null when it isn't on a block. The word there is looked for in
// the block's Markdown, as many times over as it comes before in the block's
// text (formulas by their TeX); without it, the place in proportion.
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const wordPattern = (word) => new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${word}(?![\\p{L}\\p{N}\\p{M}])`, 'gu');

// In a block's Markdown, what the preview doesn't show as text: blanked out,
// keeping the length (and so the offsets).
const NOT_SHOWN = [
  /^ {0,3}(?:`{3,}|~{3,}).*$/gm, // code fences, with the language
  /(?<=\])\((?:[^()\n]|\([^()\n]*\))*\)/g, // where links and images point
  /(?<=\])\[[^\]\n]*\]/g, // [text][label]
  /!\[[^\]\n]*\]/g, // image descriptions
  /^ {0,3}\[[^\]\n]+\]:.*$/gm, // [label]: address
  /<!--[\s\S]*?-->/g,
  /<\/?[a-z][a-z\d-]*(?=[\s/>])[^>]*>/gi, // HTML tags (not <https://…>, shown as it is)
  /\$\$[\s\S]*?\$\$/g, // formulas, shown typeset
  /\$(?=\S)[^$\n]*?\S\$(?!\d)/g,
];
const shownMarkdown = (markdown) =>
  NOT_SHOWN.reduce((text, pattern) => text.replace(pattern, (match) => ' '.repeat(match.length)), markdown);

function caretPointAt(x, y) {
  if (document.caretPositionFromPoint) {
    const position = document.caretPositionFromPoint(x, y);
    return position && { node: position.offsetNode, offset: position.offset };
  }
  const range = document.caretRangeFromPoint?.(x, y);
  return range && { node: range.startContainer, offset: range.startOffset };
}

// A block's text nodes, but for formulas' (KaTeX's own markup).
function shownTextNodes(block) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement.closest('.math') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

// How many characters of those text nodes come before the point.
function textIndexAt(nodes, { node, offset }) {
  const range = document.createRange();
  let index = 0;
  for (const text of nodes) {
    range.selectNodeContents(text);
    const where = range.comparePoint(node, offset);
    if (where > 0) {
      index += text.data.length;
      continue;
    }
    if (where === 0 && node === text) index += offset;
    break;
  }
  return index;
}

function sourceOffsetAt(x, y) {
  const point = caretPointAt(x, y);
  if (!point || !els.preview.contains(point.node)) return null;
  const element = point.node.nodeType === Node.ELEMENT_NODE ? point.node : point.node.parentElement;
  const block = element.closest('[data-source]');
  if (!block) return null;
  const start = Number(block.dataset.source);
  const markdown = active.editor.value.slice(start, Number(block.dataset.sourceEnd));

  const math = element.closest('.math[data-tex]');
  if (math && block.contains(math)) {
    const { tex } = math.dataset;
    const nth = [...block.querySelectorAll('.math[data-tex]')].filter((el) => el.dataset.tex === tex).indexOf(math);
    let at = -1;
    for (let i = 0; i <= nth; i++) {
      at = markdown.indexOf(tex, at + 1);
      if (at === -1) break;
    }
    return start + Math.max(0, at);
  }

  const nodes = shownTextNodes(block);
  const text = nodes.map((node) => node.data).join('');
  const index = textIndexAt(nodes, point);
  const guess = start + Math.round((text.length ? index / text.length : 0) * markdown.length);

  const [from, to] = wordAround(text, index);
  if (from === to) return guess;
  const word = text.slice(from, to);
  const nth = [...text.slice(0, from).matchAll(wordPattern(word))].length;
  const hits = [...shownMarkdown(markdown).matchAll(wordPattern(word))].map((match) => start + match.index);
  if (!hits.length) return guess;
  return (hits[nth] ?? nearest(hits, guess)) + Math.min(Math.max(index - from, 0), word.length);
}

// The word at index in text: the one it is in or just after, or else the next
// one. [from, to], the same when there is none.
function wordAround(text, index) {
  let from = index;
  while (from > 0 && WORD_CHAR.test(text[from - 1])) from--;
  let to = index;
  while (to < text.length && WORD_CHAR.test(text[to])) to++;
  if (from === to) {
    while (to < text.length && !WORD_CHAR.test(text[to])) to++;
    from = to;
    while (to < text.length && WORD_CHAR.test(text[to])) to++;
  }
  return [from, to];
}

const nearest = (hits, guess) => hits.reduce((best, hit) => (Math.abs(hit - guess) < Math.abs(best - guess) ? hit : best));

// The point index characters into text nodes (textIndexAt the other way round).
function textPointAt(nodes, index) {
  let rest = index;
  for (const node of nodes) {
    if (rest < node.data.length) return { node, offset: rest };
    rest -= node.data.length;
  }
  const last = nodes.at(-1);
  return last ? { node: last, offset: last.data.length } : null;
}

// And the other way: the place in the preview that shows the Markdown at an
// offset of the editor's text, a point { node, offset } in its block's text,
// found by the word there as sourceOffsetAt finds it. Between blocks, the
// start of the next one; null past the last.
function previewPointAt(offset) {
  const block = [...els.preview.querySelectorAll('[data-source]')].find((el) => Number(el.dataset.sourceEnd) > offset);
  if (!block) return null;
  const start = Number(block.dataset.source);
  if (offset <= start) return { node: block, offset: 0 };
  const markdown = active.editor.value.slice(start, Number(block.dataset.sourceEnd));
  const shown = shownMarkdown(markdown);
  const nodes = shownTextNodes(block);
  const text = nodes.map((node) => node.data).join('');
  const at = offset - start;
  let index = Math.round((at / markdown.length) * text.length);

  const [from, to] = wordAround(shown, at);
  if (from < to) {
    const word = shown.slice(from, to);
    const nth = [...shown.slice(0, from).matchAll(wordPattern(word))].length;
    const hits = [...text.matchAll(wordPattern(word))].map((match) => match.index);
    if (hits.length) index = (hits[nth] ?? nearest(hits, index)) + Math.min(Math.max(at - from, 0), word.length);
  }
  return textPointAt(nodes, index) ?? { node: block, offset: 0 };
}

// ---------------------------------------------------------------------------
// Documents and tabs

const tabDoc = (element) => docs.find((doc) => doc.tab.contains(element));

function addDoc(info, index = docs.length) {
  const editor = document.createElement('textarea');
  editor.className = 'editor';
  editor.id = `editor-${info.id}`;
  editor.hidden = true;
  editor.spellcheck = false;
  editor.placeholder = 'Start writing Markdown…';
  editor.setAttribute('autocomplete', 'off');
  editor.setAttribute('aria-label', 'Markdown source');
  // A draft: changes not saved yet, kept from before the app was closed (Android).
  editor.value = info.draft ?? info.content ?? '';
  editor.setSelectionRange(0, 0); // setting the value leaves the caret at the end, and focus would scroll there
  editor.addEventListener('scroll', () => editor === active?.editor && scrollLead === 'editor' && syncScroll('editor'), {
    passive: true,
  });

  const tab = els.tabTemplate.content.firstElementChild.cloneNode(true);
  tab.id = `tab-${info.id}`;
  tab.setAttribute('aria-controls', 'workspace');

  const savedContent = info.draft === undefined ? editor.value : info.content ?? '';
  const doc = { id: info.id, editor, tab, savedContent, dirty: false, editorShare: 0, previewShare: 0 };
  els.tabs.insertBefore(tab, docs[index]?.tab ?? null);
  docs.splice(index, 0, doc);
  els.editorPane.append(editor);
  applyDocInfo(doc, info);
  if (info.draft !== undefined) updateDirty(doc);
  reportTabOrder();
  return doc;
}

// On the desktop the main process keeps the open files for next time, in the
// tabs' order. (Android keeps its own.)
const reportTabOrder = () => api.setTabOrder?.(docs.map((doc) => doc.id));

function applyDocInfo(doc, info) {
  const baseChanged = info.baseUrl !== doc.baseUrl;
  // Saved for the first time, or under another name: its summary and
  // instructions go with it (read from the old name first, if not yet).
  const moved = 'filePath' in doc && Boolean(info.filePath) && info.filePath !== doc.filePath;
  const carried = moved && canSummarize ? sumOf(doc) : null;
  doc.name = info.name;
  doc.filePath = info.filePath;
  if (carried) {
    const target = info.filePath;
    carried.ready.then(() => api.keepSummary(target, { instructions: carried.instructions, summary: carried.summary }));
    if (doc === panelDoc) labelPanel(); // its new name
  }
  doc.baseUrl = info.baseUrl;
  doc.eol = info.eol;
  doc.tab.querySelector('.tab-name').textContent = info.name;
  doc.tab.title = info.filePath ?? `${info.name} (not saved yet)`;
  const close = doc.tab.querySelector('.tab-close');
  close.title = 'Close (Ctrl+W)';
  close.setAttribute('aria-label', `Close ${info.name}`);
  labelDuplicateNames();
  if (doc === active) showDocDetails();
  return baseChanged;
}

// Two open files with the same name: each tab also shows its folder.
function labelDuplicateNames() {
  const counts = new Map();
  for (const { name } of docs) counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + 1);
  for (const doc of docs) {
    const shared = doc.filePath && counts.get(doc.name.toLowerCase()) > 1;
    doc.tab.querySelector('.tab-dir').textContent = shared ? doc.filePath.split(/[\\/]/).at(-2) ?? '' : '';
  }
}

function showDocDetails() {
  els.statusPath.textContent = active.filePath
    ? `${active.filePath}${active.missing ? ' (no longer on disk: save to keep it)' : ''}`
    : 'Not saved yet';
  els.statusPath.title = active.filePath ?? '';
  els.statusEol.textContent = active.eol;
}

function setDirty(doc, dirty, { force = false } = {}) {
  if (dirty === doc.dirty && !force) return;
  doc.dirty = dirty;
  doc.tab.classList.toggle('is-dirty', dirty);
  api.setDirty(doc.id, dirty);
}

function updateDirty(doc) {
  setDirty(doc, Boolean(doc.missing) || doc.editor.value !== doc.savedContent);
}

// On a touch screen the editor gets the focus only from a tap: focusing it
// from here would bring up the on-screen keyboard over the document.
const touchScreen = matchMedia('(pointer: coarse)');

function focusActive() {
  if (!active) return;
  // preventScroll: a tab comes back where it was scrolled to, wherever its caret is.
  if (state.view === 'preview' || touchScreen.matches) els.previewPane.focus({ preventScroll: true });
  else active.editor.focus({ preventScroll: true });
}

// focus: 'editor' (into the document), 'tab' (keyboard on the tab strip) or false.
function activate(doc, { focus = 'editor' } = {}) {
  const previous = active;
  if (previous !== doc) {
    if (previous) {
      // Where each pane was, as a share of the way down: still the same place
      // if the document is longer by then (zoomed in, a narrower window).
      previous.editorShare = previous.editor.scrollTop / (previous.editor.scrollHeight || 1);
      previous.previewShare = els.previewPane.scrollTop / (els.previewPane.scrollHeight || 1);
      previous.editor.hidden = true;
      previous.tab.setAttribute('aria-selected', 'false');
      previous.tab.tabIndex = -1;
    }
    active = doc;
    scrollLead = 'editor'; // the preview still shows the last document
    doc.editor.hidden = false;
    doc.editor.scrollTop = doc.editorShare * doc.editor.scrollHeight;
    doc.tab.setAttribute('aria-selected', 'true');
    doc.tab.tabIndex = 0;
    els.workspace.setAttribute('aria-labelledby', doc.tab.id);
    clearStatus(); // the status bar is about the document on screen
    showDocDetails();
    render();
    if (state.view !== 'split') els.previewPane.scrollTop = doc.previewShare * els.previewPane.scrollHeight;
    api.activateDocument(doc.id);
    panelFollows(doc); // the summary panel, if open, shows this one's
  }
  doc.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (focus === 'tab') doc.tab.focus();
  else if (focus) focusActive();
}

// Removes the tab without asking; callers check for unsaved changes first.
function removeDoc(doc) {
  const index = docs.indexOf(doc);
  if (index === -1) return;
  if (reading?.doc === doc) stopReading();
  docs.splice(index, 1);
  doc.editor.remove();
  doc.tab.remove();
  api.closeDocument(doc.id);
  reportTabOrder();
  labelDuplicateNames();
  if (active === doc) {
    active = null;
    // Like a browser: the tab to the right takes its place, or the one to the left.
    if (docs.length) activate(docs[Math.min(index, docs.length - 1)]);
  }
}

function cycleTab(step) {
  if (docs.length < 2) return;
  const index = docs.indexOf(active);
  activate(docs[(index + step + docs.length) % docs.length]);
}

// A fresh Untitled tab nobody has typed in yet gets replaced by the next file opened.
const isBlank = (doc) => !doc.filePath && !doc.dirty && doc.editor.value === '';

// Shows files the main process opened: new ones get tabs, ones already open
// are switched to. The last of them ends up on screen.
function showOpened(infos) {
  if (!infos?.length) return;
  const blank = active && isBlank(active) ? active : null;
  let insertAt = blank ? docs.indexOf(blank) + 1 : docs.length;
  let added = false;
  let target = null;
  for (const info of infos) {
    target = docs.find((doc) => doc.id === info.id);
    if (!target) {
      target = addDoc(info, insertAt++);
      added = true;
    }
  }
  activate(target);
  if (blank && added && blank !== target) removeDoc(blank);
}

async function newDocument() {
  const info = await api.newDocument();
  if (info) activate(addDoc(info));
}

// Replaces a tab's whole text (a reload); the caret and scroll stay where they
// were. Not through execCommand: Chromium's Redo of a whole-text replacement
// drops its first line, so this clears the tab's undo history instead.
function replaceText(doc, text) {
  const { editor } = doc;
  const { scrollTop, selectionStart, selectionEnd } = editor;
  editor.value = text;
  editor.setSelectionRange(Math.min(selectionStart, text.length), Math.min(selectionEnd, text.length));
  editor.scrollTop = scrollTop;
  updateDirty(doc);
  if (doc === active) render();
}

// ---------------------------------------------------------------------------
// File actions

// One file action at a time (a second Ctrl+O while a dialog is up is ignored).
// Queued actions, like files arriving from outside, wait their turn instead.
let busy = null;
function exclusive(task, { queue = false } = {}) {
  return async (...args) => {
    if (busy && !queue) return undefined;
    while (busy) await busy.catch(() => {});
    const run = (async () => task(...args))();
    busy = run;
    try {
      return await run;
    } finally {
      if (busy === run) busy = null;
    }
  };
}

async function save(doc, { as = false } = {}) {
  const content = doc.editor.value;
  const info = await (as ? api.saveAs(doc.id, content) : api.save(doc.id, content));
  if (!info) return false;
  doc.missing = false;
  const baseChanged = applyDocInfo(doc, info);
  doc.savedContent = content;
  // Forced, to resync the main process; still dirty if typed into during the dialog.
  setDirty(doc, doc.editor.value !== content, { force: true });
  if (baseChanged && doc === active) render();
  return true;
}

// Resolves to true when it's fine to close the document.
async function confirmDiscard(doc) {
  if (!doc.dirty) return true;
  activate(doc); // show which document the question is about
  const choice = await api.confirmUnsaved([doc.id]);
  if (choice === 'save') return save(doc);
  return choice === 'discard';
}

// The same for several documents (closing all tabs, or the window): one
// question covers every unsaved one.
async function confirmDiscardAll(list) {
  const unsaved = list.filter((doc) => doc.dirty);
  if (unsaved.length === 0) return true;
  if (unsaved.length === 1) activate(unsaved[0]);
  const choice = await api.confirmUnsaved(unsaved.map((doc) => doc.id));
  if (choice === 'discard') return true;
  if (choice !== 'save') return false;
  for (const doc of unsaved) {
    activate(doc);
    if (!(await save(doc))) return false; // a cancelled Save As stops here
  }
  return true;
}

const actions = {
  new: exclusive(newDocument, { queue: true }), // no dialog: every click counts
  open: exclusive(async () => showOpened(await api.openDialog())),
  openPaths: exclusive(async (paths) => showOpened(await api.openPaths(paths)), { queue: true }),
  save: exclusive(() => save(active)),
  saveAs: exclusive(() => save(active, { as: true })),
  closeTab: exclusive(async (doc) => {
    if (!(await confirmDiscard(doc))) return;
    removeDoc(doc);
    if (docs.length === 0) await newDocument(); // there is always a tab to type into
    focusActive();
  }),
  closeAll: exclusive(async () => {
    if (!(await confirmDiscardAll(docs))) return;
    // The active tab goes last, so no other tab is brought up on the way out.
    for (const doc of [...docs.filter((d) => d !== active), active]) removeDoc(doc);
    await newDocument();
  }),
  // Some of the tabs (the tab menu's Close Others, to the Left or Right, All
  // Saved), with one question about the unsaved ones among them. If the tab
  // in front goes, keep (the tab the menu was opened on) comes to the front.
  closeTabs: exclusive(async (list, keep = null) => {
    const closing = list.filter((doc) => docs.includes(doc));
    if (!closing.length || !(await confirmDiscardAll(closing))) return;
    if (closing.includes(active) && keep && docs.includes(keep) && !closing.includes(keep)) activate(keep);
    for (const doc of [...closing.filter((d) => d !== active), ...closing.filter((d) => d === active)]) removeDoc(doc);
    if (docs.length === 0) await newDocument(); // there is always a tab to type into
    focusActive();
  }),
  // Queued: closing while an export runs asks once it's done, instead of doing nothing.
  closeWindow: exclusive(async () => {
    if (await confirmDiscardAll(docs)) api.closeWindow();
  }, { queue: true }),
  // Another program changed the file: ask, then reload or keep this version.
  diskChange: exclusive(async (doc) => {
    const change = doc.diskChange; // the latest, if it changed again while waiting
    doc.diskChange = null;
    if (!change || !docs.includes(doc)) return;
    if (doc.editor.value === change.content) {
      // Already what the file says (the same edit made here and there).
      doc.savedContent = change.content;
      applyDocInfo(doc, change);
      updateDirty(doc);
      return;
    }
    activate(doc); // show which document the question is about
    const choice = await api.confirmReload(doc.id, change.digest);
    if (choice !== 'reload' && choice !== 'keep') return; // stale: a newer change or a save came first
    doc.savedContent = change.content;
    applyDocInfo(doc, change);
    if (choice === 'reload') {
      // Unsaved changes replaced: for a few seconds, a way back to them.
      const before = doc.dirty ? doc.editor.value : null;
      replaceText(doc, change.content);
      const undo = {
        label: 'Undo',
        run: () => {
          clearStatus();
          if (docs.includes(doc)) replaceText(doc, before);
        },
      };
      showStatus(`Reloaded ${doc.name}.`, before === null ? undefined : undo);
    } else {
      showStatus(`Kept your version of ${doc.name}. Saving it replaces the file on disk.`);
    }
    updateDirty(doc);
  }, { queue: true }),
  // Prints the active tab's preview (print styles in styles.css hide the rest).
  print: exclusive(async () => {
    render(); // include the latest keystrokes
    const appTitle = document.title;
    document.title = active.name; // names the print job
    try {
      await api.print();
    } finally {
      document.title = appTitle;
    }
  }),
  // Always the document in the active tab.
  export: exclusive(async (format) => {
    const doc = active;
    const markdown = doc.editor.value;
    // Same HTML the preview shows, with image paths left as written. The box
    // is in a document of its own: in this one, its images would start
    // loading, relative to the app rather than the file.
    const box = document.implementation.createHTMLDocument('').createElement('div');
    box.append(renderMarkdown(markdown));
    const html = box.innerHTML;
    const result = await api.exportDocument(doc.id, format, { markdown, html });
    if (result && doc === active) {
      showStatus(`Exported ${result.name}`, { label: 'Show in folder', run: () => api.revealExport() });
    }
  }),
};

// ---------------------------------------------------------------------------
// Status bar messages

let statusTimer = 0;

function showStatus(message, action) {
  clearTimeout(statusTimer);
  els.statusPath.hidden = true;
  els.statusMessage.textContent = message;
  els.statusMessage.hidden = false;
  els.statusAction.hidden = !action;
  els.statusAction.textContent = action?.label ?? '';
  els.statusAction.onclick = action?.run ?? null;
  statusTimer = setTimeout(clearStatus, 10_000);
}

function clearStatus() {
  clearTimeout(statusTimer);
  els.statusMessage.hidden = true;
  els.statusAction.hidden = true;
  els.statusPath.hidden = false;
}

// ---------------------------------------------------------------------------
// Read aloud

// What is read: the preview's words, block by block (headings, paragraphs,
// list items, table rows), without code blocks, images or link addresses.
// The reading service (src/tts.js) gets it a few paragraphs at a time, the
// first piece short so the voice starts soon; the next piece is fetched while
// one plays. The paragraphs being read are tinted in the preview.

const SILENT = new Set([
  'PRE', 'HR', 'IMG', 'PICTURE', 'VIDEO', 'AUDIO', 'svg', 'SVG', 'MATH', 'INPUT', 'BUTTON', 'SELECT',
  'TEXTAREA', 'SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME',
]);
const CONTAINERS = new Set([
  'UL', 'OL', 'DL', 'BLOCKQUOTE', 'DIV', 'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'NAV', 'MAIN',
  'DETAILS', 'FIGURE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'CENTER',
]);
const BLOCKS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'DT', 'DD', 'TR', 'SUMMARY', 'FIGCAPTION', 'CAPTION', 'ADDRESS',
]);
const isBlock = (el) => CONTAINERS.has(el.tagName) || BLOCKS.has(el.tagName);
// Display formulas are skipped, like code blocks; formulas in a sentence are read.
const isSilent = (el) => SILENT.has(el.tagName) || el.classList.contains('math-display');
const hasOwnText = (el) => [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());
const ENDS_SENTENCE = /[.!?…:;]["'»“”’)\]]*$/;
const BARE_URL = /^(?:https?:\/\/|www\.)\S+$/i;

const FIRST_PIECE = 250; // characters: short, so the voice starts soon
const PIECE = 900; // then a few paragraphs at a time
const MAX_PIECE = 1600; // Google takes 5,000 bytes, and a letter can be 3 (Cyrillic: 2)

// A link written as a bare address is read as its site: "github.com".
function siteName(url) {
  try {
    return new URL(/^www\./i.test(url) ? `http://${url}` : url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// A formula is read as its symbols, "y = − 0.150 + 0.106 x", taken from the
// MathML KaTeX writes for screen readers, without accents (the hat of ŷ).
// Each typeset formula holds its text twice, so its plain text won't do.
const MATH_TOKENS = new Set(['mi', 'mn', 'mo', 'mtext', 'ms']);

function spokenMath(el) {
  const semantics = el.querySelector('semantics');
  if (!semantics) {
    // Not typeset (a mistake in the TeX): its words, without backslashes and braces.
    return (el.dataset.tex ?? el.textContent).replace(/\\([a-z]+)/gi, '$1').replace(/[\\{}]/g, ' ');
  }
  const words = [];
  const walk = (node) => {
    const name = node.localName;
    if (name === 'annotation' || name === 'annotation-xml') return;
    if (MATH_TOKENS.has(name)) {
      // Without invisible operators, or the backslash of an unknown command.
      const word = node.textContent.replace(/[⁡-⁤]/g, '').replace(/^\\(?=[a-z])/i, '').trim();
      if (word) words.push(word);
      return;
    }
    const accent =
      (name === 'mover' && node.getAttribute('accent') === 'true') ||
      (name === 'munder' && node.getAttribute('accentunder') === 'true');
    for (const child of accent ? [node.firstElementChild] : node.children) if (child) walk(child);
  };
  walk(semantics);
  return words.join(' ');
}

// One line of words: no runs of spaces, none before punctuation ("of x .",
// where a formula ended the sentence).
const tidy = (text) => text.replace(/\s+/g, ' ').replace(/ (?=[.,;:!?…])/g, '').trim();

// The words of one block, leaving out the blocks nested in it. With from, a
// point in the block (Read from Here), only those from the word the point is
// in on: none when it's past them all.
function spokenText(el, from = null) {
  if (el.tagName === 'TR') return [...el.cells].map((cell) => spokenText(cell, from)).filter(Boolean).join(', ');
  let text = '';
  let cut = from ? null : 0;
  const range = from && document.createRange();
  // Is the point before this node, or in it? Then the words start here: in a
  // text node, at the point; a formula or an address is read whole.
  const reach = (node, whole) => {
    if (cut !== null) return;
    if (whole) range.selectNode(node);
    else range.selectNodeContents(node);
    const where = range.comparePoint(from.node, from.offset);
    if (where < 0) cut = text.length;
    else if (where === 0) cut = text.length + (!whole && from.node === node ? from.offset : 0);
  };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        reach(child, false);
        text += child.data;
      } else if (child.nodeType === Node.ELEMENT_NODE && !isSilent(child) && !isBlock(child)) {
        if (child.tagName === 'BR') text += ' ';
        else if (child.classList.contains('math-inline')) {
          reach(child, true);
          text += ` ${spokenMath(child)} `;
        } else if (child.tagName === 'A' && BARE_URL.test(child.textContent.trim())) {
          reach(child, true);
          text += ` ${siteName(child.textContent.trim())} `;
        } else walk(child);
      }
    }
  };
  walk(el);
  if (cut === null) return '';
  while (cut > 0 && WORD_CHAR.test(text[cut - 1])) cut--; // the whole of the word the point is in
  return tidy(text.slice(cut));
}

const asSentence = (text) => (ENDS_SENTENCE.test(text) ? text : `${text}.`);

// [{ el, text, heading }] in reading order. Each text ends a sentence, so the
// voice pauses after headings and list items too.
function speechBlocks(root) {
  const blocks = [];
  const collect = (elements) => {
    for (const el of elements) {
      if (isSilent(el)) continue;
      if (CONTAINERS.has(el.tagName) && !hasOwnText(el)) {
        collect(el.children);
        continue;
      }
      const text = spokenText(el);
      if (text) {
        blocks.push({ el, text: asSentence(text), heading: /^H[1-6]$/.test(el.tagName) });
      }
      collect([...el.children].filter(isBlock)); // a list inside a list item
    }
  };
  collect(root.children);
  return blocks;
}

// Read from Here: the preview's (or root's: the summary) blocks from a point in
// it on, the first from the word the point is in (past a block's words, or in
// a code block or an image, from the next block), and that first one's index
// among them all: { blocks, first }, or null when there's nothing after the
// point to read.
function readingFrom(point, root = els.preview) {
  if (!point || !root.contains(point.node)) return null;
  const blocks = speechBlocks(root);
  // The innermost block the point is in: one nested in another comes after it.
  const inside = blocks.findLastIndex(({ el }) => el.contains(point.node));
  const text = inside === -1 ? '' : spokenText(blocks[inside].el, point);
  if (text) return { first: inside, blocks: [{ ...blocks[inside], text: asSentence(text) }, ...blocks.slice(inside + 1)] };
  const at = document.createRange();
  at.setStart(point.node, point.offset);
  const next = blocks.findIndex(({ el }) => at.comparePoint(el, 0) > 0);
  return next === -1 ? null : { first: next, blocks: blocks.slice(next) };
}

// A block too long for one request is cut after a sentence, else at a space.
function splitLong(text) {
  const parts = [];
  let rest = text;
  while (rest.length > MAX_PIECE) {
    const head = rest.slice(0, MAX_PIECE);
    let cut = 0;
    for (const match of head.matchAll(/[.!?…]["'»“”’)\]]*\s/g)) cut = match.index + match[0].length;
    if (cut < MAX_PIECE / 2) cut = head.lastIndexOf(' ') + 1;
    if (cut <= 0) cut = MAX_PIECE;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut);
  }
  if (rest.trim()) parts.push(rest.trim());
  return parts;
}

const SCRIPTS = Object.entries({
  latin: /\p{Script=Latin}/gu,
  cyrillic: /\p{Script=Cyrillic}/gu,
  greek: /\p{Script=Greek}/gu,
  arabic: /\p{Script=Arabic}/gu,
  hebrew: /\p{Script=Hebrew}/gu,
  cjk: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu,
  devanagari: /\p{Script=Devanagari}/gu,
});

// The alphabet most of the letters are in, or null when there are none.
function scriptOf(text) {
  let best = null;
  let most = 0;
  for (const [name, letters] of SCRIPTS) {
    const count = text.match(letters)?.length ?? 0;
    if (count > most) [best, most] = [name, count];
  }
  return best;
}

// Pieces of text for the service: { text, first, last } (indexes of blocks).
// A heading stays with the paragraph after it. The service reads a piece in
// one voice, so a change of alphabet (a Bulgarian section in an English
// document) starts a new piece.
function makePieces(blocks) {
  const pieces = [];
  let piece = null;
  blocks.forEach((block, index) => {
    const script = scriptOf(block.text);
    if (piece?.script && script && script !== piece.script) {
      pieces.push(piece);
      piece = null;
    }
    for (const text of splitLong(block.text)) {
      if (piece && piece.text.length + 1 + text.length > MAX_PIECE) {
        pieces.push(piece);
        piece = null;
      }
      if (piece) {
        piece.text += `\n${text}`;
        piece.last = index;
        piece.script ??= script;
      } else {
        piece = { text, first: index, last: index, script };
      }
      if (piece.text.length >= (pieces.length ? PIECE : FIRST_PIECE) && !block.heading) {
        pieces.push(piece);
        piece = null;
      }
    }
  });
  if (piece) pieces.push(piece);
  return pieces;
}

// Where the reader was last, 'editor', 'preview' or 'summary' (the summary
// panel): a selection there is what gets read, even when the focus has since
// moved to the toolbar (the speed list).
let lastArea = 'editor';

// The text selected there: { markdown } in the editor, { text } in the
// preview, or null.
function currentSelection() {
  if (!active) return null;
  if (lastArea === 'editor' && state.view !== 'preview') {
    const { selectionStart: start, selectionEnd: end, value } = active.editor;
    const markdown = value.slice(start, end);
    return markdown.trim() ? { markdown } : null;
  }
  const selection = window.getSelection();
  if (selection.isCollapsed || !els.preview.contains(selection.anchorNode) || !els.preview.contains(selection.focusNode)) {
    return null;
  }
  const text = selectedText(selection);
  return text.trim() ? { text } : null;
}

const LINE_BREAKS = new Set([...CONTAINERS, ...BLOCKS, 'BR', 'PRE', 'HR']);

// The selected preview text, a line per block. With formulas in it, a copy of
// the selection is read instead, each formula as spokenMath reads it (whole,
// even when only part of it is selected) and display formulas left out.
function selectedText(selection) {
  const range = selection.getRangeAt(0);
  const formulas = [...els.preview.querySelectorAll('.math')].filter((el) => range.intersectsNode(el));
  if (!formulas.length) return selection.toString();

  const box = document.implementation.createHTMLDocument('').createElement('div'); // copies of images don't load
  box.append(range.cloneContents());
  const copies = box.querySelectorAll('.math');
  copies.forEach((copy, i) => {
    const formula = copies.length === formulas.length ? formulas[i] : copy;
    copy.replaceWith(formula.classList.contains('math-display') ? '\n' : ` ${spokenMath(formula)} `);
  });
  let text = '';
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.data;
      else if (child.nodeType !== Node.ELEMENT_NODE || child.tagName === 'STYLE' || child.tagName === 'SCRIPT') continue;
      else if (LINE_BREAKS.has(child.tagName)) {
        text += '\n';
        walk(child);
        text += '\n';
      } else {
        if (child.tagName === 'TD' || child.tagName === 'TH') text += ' ';
        walk(child);
      }
    }
  };
  walk(box);
  return text.replace(/[ \t]+(?=[.,;:!?…])/g, ''); // "of x ." → "of x."
}

// The selection as blocks to read (the editor's Markdown as the preview
// would show it), or null when nothing is selected.
function selectedBlocks() {
  const selected = currentSelection();
  if (!selected) return null;
  if (selected.markdown) {
    return speechBlocks(renderMarkdown(selected.markdown));
  }
  return lineBlocks(selected.text);
}

// Plain text as blocks to read, a line each.
const lineBlocks = (text) =>
  text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => ({ text: asSentence(line) }));

// The text selected in the summary panel, as blocks to read, or null.
function summarySelectionBlocks() {
  const selection = window.getSelection();
  if (selection.isCollapsed || !els.summaryText.contains(selection.anchorNode) || !els.summaryText.contains(selection.focusNode)) {
    return null;
  }
  const blocks = lineBlocks(selection.toString());
  return blocks.length ? blocks : null;
}

// How fast the service reads: 0.5 to 2, 1 being the voice's own speed.
let readingSpeed = 1;

// Read Aloud Settings as the main process keeps them (src/tts.js):
// { settings, providers, languages, models, defaults }. Defaults until they
// arrive.
let readAloud = {
  settings: { provider: 'service', highlight: true, follow: true },
  providers: [],
  languages: { latin: [], cyrillic: [] },
  models: [],
  defaults: {},
};

// The reading in progress: { doc, summary (the summaryShown being read, if it
// is the summary), selection, first (the block of the preview, or of the
// summary, it started at), pieces, index, audio, clips (piece index -> clip,
// see clipFor), waiting, paused }.
let reading = null;

// Reads the selection, or else the whole document; with from (readingFrom),
// from a place on. A reading already going stops first. Text selected in the
// summary panel, where the reader was last, is read from there.
function startReading(from = null) {
  if (!active) return;
  if (!from && lastArea === 'summary' && summarySelectionBlocks()) {
    readSummary();
    return;
  }
  stopReading();
  const selected = from ? null : selectedBlocks(); // before render(), which would clear a selection in the preview
  if (!selected && !from) render(); // the latest keystrokes
  const pieces = makePieces(from?.blocks ?? selected ?? speechBlocks(els.preview));
  if (!pieces.length) {
    showStatus(selected ? 'The selection has no words to read aloud.' : 'This document has no words to read aloud.');
    return;
  }
  beginReading({ doc: active, selection: Boolean(selected), first: from?.first ?? 0, pieces });
}

// Reads the summary in the panel: the part selected in it, or all of it; with
// from (readingFrom in it), from a place on. Not while it's being written.
function readSummary(from = null) {
  if (!summaryShown?.markdown) return; // none, or one on its way
  stopReading();
  const selected = from ? null : summarySelectionBlocks();
  const pieces = makePieces(from?.blocks ?? selected ?? speechBlocks(els.summaryText));
  if (!pieces.length) {
    showStatus('The summary has no words to read aloud.');
    return;
  }
  beginReading({ doc: null, summary: summaryShown, selection: Boolean(selected), first: from?.first ?? 0, pieces }); // no tab: closing one doesn't stop it
}

function beginReading(session) {
  Object.assign(session, { index: 0, audio: new Audio(), clips: new Map() });
  const { pieces } = session;
  session.audio.addEventListener('ended', () => {
    if (reading !== session) return;
    if (session.index + 1 < pieces.length) playPiece(session, session.index + 1);
    else stopReading();
  });
  session.audio.addEventListener('error', () => {
    if (reading !== session || !session.audio.getAttribute('src')) return;
    stopReading();
    showStatus("The audio couldn't be played.");
  });
  reading = session;
  playPiece(session, 0);
}

// The audio for one piece at the reading speed, asked for once: { speed, url:
// Promise of a blob: URL, or null, fixed }. speed becomes the speed it was
// made at; fixed, when the service couldn't make it at the one asked for (the
// player makes up the difference, at any speed). An error stops the reading
// (the main process has already shown it). A clip dropped for a new speed
// comes to null.
function clipFor(session, index) {
  let clip = session.clips.get(index);
  if (!clip && index < session.pieces.length) {
    clip = { speed: readingSpeed, fixed: false };
    const { text, script } = session.pieces[index];
    clip.url = api
      .speak(text, { speed: clip.speed, script })
      .catch(() => null)
      .then((result) => {
        if (reading !== session || session.clips.get(index) !== clip) return null;
        if (!result) {
          stopReading();
          return null;
        }
        if (Number.isFinite(result.speed) && result.speed !== clip.speed) {
          clip.speed = result.speed;
          clip.fixed = true;
        }
        return URL.createObjectURL(new Blob([result.audio], { type: 'audio/mpeg' }));
      });
    session.clips.set(index, clip);
  }
  return clip;
}

// How much faster than it was made a clip plays: 1, except for the part that
// was playing when the speed changed (see changeSpeed).
function setPlaybackRate(audio, rate) {
  audio.defaultPlaybackRate = rate; // a new src resets playbackRate to this
  audio.playbackRate = rate;
}

async function playPiece(session, index) {
  session.index = index;
  session.waiting = true;
  updateReading({ scroll: true });
  const clip = clipFor(session, index);
  const url = await clip.url;
  if (reading !== session || !url || session.clips.get(index) !== clip) return;
  clipFor(session, index + 1); // ready by the time this one ends
  session.waiting = false;
  session.audio.src = url;
  setPlaybackRate(session.audio, readingSpeed / clip.speed);
  if (!session.paused) session.audio.play().catch(() => {}); // a pause meanwhile interrupts play()
  updateReading();
}

// A new speed while reading: the part playing changes speed at once (the
// player stretches it, keeping the pitch), and the parts after it are asked
// for again at the new speed, unless the service can't change the speed
// anyway (asking again would only be paid for twice).
function changeSpeed(session) {
  const playing = session.waiting ? null : session.clips.get(session.index);
  for (const [index, clip] of session.clips) {
    if (clip === playing || clip.fixed) continue;
    session.clips.delete(index);
    clip.url.then((url) => url && URL.revokeObjectURL(url));
  }
  api.stopSpeaking(); // the requests for them still on the way
  if (playing) {
    setPlaybackRate(session.audio, readingSpeed / playing.speed);
    clipFor(session, session.index + 1);
  } else {
    playPiece(session, session.index);
  }
}

function setReadingSpeed(speed, { remember = true } = {}) {
  if (![...els.readingSpeed.options].some((option) => Number(option.value) === speed)) speed = 1;
  els.readingSpeed.value = String(speed);
  if (els.setSpeed.options.length) els.setSpeed.value = String(speed); // the settings dialog's copy
  if (speed === readingSpeed) return;
  readingSpeed = speed;
  if (remember) {
    try {
      localStorage.setItem('readingSpeed', String(speed));
    } catch {
      /* storage unavailable: the speed just won't be remembered */
    }
  }
  if (reading) changeSpeed(reading);
}

function stopReading() {
  const session = reading;
  if (!session) return;
  reading = null;
  api.stopSpeaking();
  session.audio.pause();
  session.audio.removeAttribute('src');
  for (const clip of session.clips.values()) clip.url.then((url) => url && URL.revokeObjectURL(url));
  updateReading();
}

function togglePause() {
  const session = reading;
  if (!session) return;
  session.paused = !session.paused;
  if (session.paused) session.audio.pause();
  else if (!session.waiting) session.audio.play().catch(() => {});
  updateReading();
}

function readingStatus(session) {
  let what = session.selection ? 'the selection' : session.doc?.name;
  if (session.summary) what = session.selection ? 'the selection of the summary' : 'the summary';
  const part = session.pieces.length > 1 ? `, part ${session.index + 1} of ${session.pieces.length}` : '';
  if (session.paused) return `Paused reading ${what}${part}`;
  if (session.waiting) return `Getting the audio for ${what}${part}…`;
  return `Reading ${what} aloud${part}`;
}

function updateReading({ scroll = false } = {}) {
  const session = reading;
  els.readButton.setAttribute('aria-pressed', String(Boolean(session)));
  updateReadTitle();
  els.statusReading.hidden = !session;
  if (session) {
    els.readingText.textContent = readingStatus(session);
    els.readingPause.textContent = session.paused ? 'Resume' : 'Pause';
  }
  markReadingPlace({ scroll });
  updateSummaryControls();
}

// The button says what it will do: stop, read the selection, or read it all.
function updateReadTitle() {
  let title = 'Read aloud';
  if (reading) title = 'Stop reading';
  else if (currentSelection() || (lastArea === 'summary' && summarySelectionBlocks())) title = 'Read the selection aloud';
  els.readButton.title = `${title} (Ctrl+Shift+U)`;
  updateSummarizeTitle();
  updateSummaryReadTitle();
}

// Tints the blocks being read in the preview (when it shows that document)
// or in the summary panel, and with scroll, brings them into view if they're
// off screen.
function markReadingPlace({ scroll = false } = {}) {
  for (const el of document.querySelectorAll('.is-reading')) el.classList.remove('is-reading');
  const session = reading;
  if (!session || session.selection) return;
  const summary = Boolean(session.summary);
  if (summary ? session.summary !== summaryShown || els.summaryPanel.hidden : session.doc !== active) return;
  const { highlight, follow } = readAloud.settings;
  scroll &&= follow && (summary || state.view !== 'editor');
  if (!highlight && !scroll) return;
  const { first, last } = session.pieces[session.index];
  const place = speechBlocks(summary ? els.summaryText : els.preview)
    .slice(session.first + first, session.first + last + 1)
    .map((block) => block.el);
  if (highlight) for (const el of place) el.classList.add('is-reading');
  if (!scroll || !place.length) return;
  const pane = (summary ? els.summaryBody : els.previewPane).getBoundingClientRect();
  const top = place[0].getBoundingClientRect().top;
  if (top < pane.top || top > pane.bottom - 48) {
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    place[0].scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
  }
}

// ---------------------------------------------------------------------------
// Read Aloud Settings (File > Read Aloud Settings, or the sliders icon). Each
// change is saved at once; the text fields when they lose the focus. A
// field's data-setting says where its value is kept: "provider", or
// "azure.region" for a field of one service.

const LET_SERVICE_DECIDE = 'Let the service decide';

// What the last check of each service found: provider -> { lists: { voices,
// models, defaultModel } }, for the choices.
const checked = new Map();

async function loadReadAloudSettings() {
  readAloud = (await api.readAloudSettings()) ?? readAloud;
}

const settingOf = (path) => path.split('.').reduce((value, name) => value?.[name], readAloud.settings);

function patchFor(path, value) {
  const [section, field] = path.split('.');
  return field ? { [section]: { [field]: value } } : { [section]: value };
}

// options: [value, label] pairs, or [group, [[value, label], ...]] groups. A
// saved value that isn't among them (a voice, before the list has come) is
// shown as it is.
function fillSelect(select, options, value) {
  select.replaceChildren(
    ...options.map(([optionValue, label]) => {
      if (!Array.isArray(label)) return new Option(label, optionValue);
      const group = document.createElement('optgroup');
      group.label = optionValue;
      group.append(...label.map(([v, l]) => new Option(l, v)));
      return group;
    }),
  );
  if (![...select.options].some((option) => option.value === value)) select.append(new Option(value, value));
  select.value = value;
}

const modelLabel = (id) => readAloud.models.find(([value]) => value === id)?.[1] ?? id;

// The e-Prosveta service's AIs. Once a check has found out, only those the key
// may use, with the default for it and which can't be reached now.
function serviceModels({ models, defaultModel = '' }) {
  const allowed = models ?? readAloud.models.map(([id, label]) => ({ id, label }));
  const fallback =
    defaultModel === 'none' ? "The service's default (no AI)" : defaultModel ? `The service's default (${modelLabel(defaultModel)})` : "The service's default";
  const options = [['', fallback], ...allowed.map((m) => [m.id, m.ready === false ? `${m.label} (not reachable now)` : m.label])];
  const chosen = settingOf('service.model');
  if (models && chosen && !models.some((m) => m.id === chosen)) options.push([chosen, `${modelLabel(chosen)} (not allowed for this key)`]);
  return options;
}

function choicesFor(path) {
  const { providers, languages, defaults } = readAloud;
  if (path === 'provider') return providers;
  const [section, field] = path.split('.');
  const lists = checked.get(section)?.lists ?? {};
  if (section === 'service') return field === 'model' ? serviceModels(lists) : [['', LET_SERVICE_DECIDE], ...languages[field]];
  const fallback = [['', defaults[section]?.[field] ?? 'Default']];
  return [...fallback, ...((field === 'model' ? lists.models : lists.voices) ?? [])];
}

// The lists of the chosen service's section (voices can run to a thousand,
// so the hidden sections' are left until they're shown).
function fillChoices() {
  for (const field of els.setFields) {
    if (field.tagName !== 'SELECT' || field.closest('section[data-provider]')?.hidden) continue;
    fillSelect(field, choicesFor(field.dataset.setting), settingOf(field.dataset.setting) ?? '');
  }
}

// Shows the saved values (also after a save, which may tidy them up).
function showSettingsValues() {
  fillSelect(els.setSpeed, [...els.readingSpeed.options].map((o) => [o.value, o.textContent]), String(readingSpeed));
  for (const section of els.setProviders) section.hidden = section.dataset.provider !== readAloud.settings.provider;
  for (const field of els.setFields) {
    const value = settingOf(field.dataset.setting);
    if (field.type === 'checkbox') field.checked = Boolean(value);
    else if (field.tagName !== 'SELECT') field.value = value ?? '';
  }
  fillChoices();
}

async function saveSettings(patch) {
  const next = await api.updateReadAloudSettings(patch);
  if (next) readAloud = next;
  showSettingsValues(); // a failed save puts the old values back
  if (reading) markReadingPlace();
  return Boolean(next);
}

const fieldValue = (field) => (field.type === 'checkbox' ? field.checked : field.value);

// A changed field is saved. When it changes how the service is reached (which
// one, its key or region), the service is checked again.
async function saveField(field) {
  const path = field.dataset.setting;
  const value = fieldValue(field);
  if ((typeof value === 'string' ? value.trim() : value) === settingOf(path)) return;
  const saved = await saveSettings(patchFor(path, value));
  if (saved && els.settings.open && /^(provider|\w+\.(key|region))$/.test(path)) checkService();
}

let checkRun = 0;

async function checkService() {
  const run = ++checkRun;
  els.setStatus.dataset.state = 'busy';
  els.setStatus.textContent = 'Checking…';
  const result = await api.checkReadingService();
  if (run !== checkRun || !result) return;
  if (result.lists) checked.set(result.provider, result);
  els.setStatus.dataset.state = result.good ? 'good' : 'bad';
  els.setStatus.textContent = result.text;
  fillChoices(); // not the text fields, which may be being typed in
}

async function showReadSettings() {
  if (els.settings.open) return;
  await loadReadAloudSettings();
  showSettingsValues();
  els.setStatus.textContent = '';
  els.settings.showModal();
  checkService();
}

els.setSpeed.addEventListener('change', () => setReadingSpeed(Number(els.setSpeed.value)));
for (const field of els.setFields) field.addEventListener('change', () => saveField(field));
els.setCheck.addEventListener('click', checkService);
els.settings.addEventListener('close', () => {
  for (const field of els.setFields) if (field.tagName === 'INPUT' && field.type !== 'checkbox') saveField(field); // typed in, then Done or Enter
  checkRun += 1; // a check still running has nothing to show
  focusActive();
});

// ---------------------------------------------------------------------------
// Summaries (File > Summarize, Ctrl+Shift+M, or the toolbar's lines-and-spark
// button). The selection, or else the active tab's Markdown, goes to the
// model chosen in Summary Settings (src/summarize.js), and the summary shows
// in a panel beside the document as it is written.
//
// The panel is about the active tab: another tab shows its own last summary
// (or none yet) and its own instructions. MD++ keeps each document's
// instructions and last summary by its file's path (src/summary-store.js);
// a new document's stay with its tab until it is saved. Summarize shows the
// kept summary when asking again would ask the same (the same text, settings
// and instructions); Summarize again always asks. Each tab can have a
// summary on its way. Desktop only: Android has no api.summarize, and the
// button stays hidden there.

const canSummarize = typeof api.summarize === 'function';
let summaryRun = 0; // the latest run's number
const summaryRuns = new Map(); // run number -> the run on its way: { id, doc, source, text, instructions }
let panelDoc = null; // the document the panel shows
let summaryShown = null; // the summary on show: the kept one, or what came before Stop
let summaryFrame = 0;
// What Summary Settings shows (src/summarize.js, describe).
let summarySetup = null;

async function loadSummarySettings() {
  if (canSummarize) summarySetup = (await api.summarySettings()) ?? summarySetup;
}

const usingChatgptPlan = () => summarySetup?.settings.provider === 'chatgpt' && summarySetup.settings.chatgpt.auth === 'account';

/**
 * A document's summaries: { loaded, ready (a promise: the kept ones are in),
 * instructions, summary (the last one made: { markdown, label, at, part,
 * passage, stamp, textStamp, instructions, plan, note }), run (on its way),
 * outcome (the last run's, if it made no summary: { source, stopped (what
 * came before Stop, as a summary) } or { source, error, action }), stale
 * (a word on the summary: the document changed since…) }.
 */
function sumOf(doc) {
  if (doc.sum) return doc.sum;
  const sum = { loaded: false, ready: null, instructions: '', summary: null, run: null, outcome: null, stale: '' };
  doc.sum = sum;
  const fromFile = doc.filePath && canSummarize ? api.keptSummary(doc.filePath) : Promise.resolve(null);
  sum.ready = fromFile
    .catch(() => null)
    .then((kept) => {
      if (kept && !sum.edited) sum.instructions = kept.instructions ?? '';
      if (kept?.summary && !sum.summary && !sum.run) sum.summary = kept.summary;
      sum.loaded = true;
    });
  return sum;
}

// What MD++ keeps for doc's file (nothing yet, if it has none).
function keepSum(doc, patch) {
  if (doc.filePath && canSummarize) api.keepSummary(doc.filePath, patch);
}

function updateSummarizeTitle() {
  let title = 'Summarize';
  if (active?.sum?.run) title = 'Stop the summary';
  else if (currentSelection()) title = 'Summarize the selection';
  els.summarizeButton.title = `${title} (Ctrl+Shift+M)`;
}

function setSummaryStatus(stateName, text, action = null) {
  els.summaryStatus.dataset.state = stateName;
  els.summaryStatus.textContent = text;
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link';
    button.textContent = action.label;
    button.addEventListener('click', () => (action.url ? api.openExternal(action.url) : action.run()));
    els.summaryStatus.append(' ', button);
  }
}

function updateSummaryControls() {
  const sum = panelDoc?.sum;
  const running = Boolean(sum?.run);
  const readingIt = Boolean(reading?.summary) && reading.summary === summaryShown;
  els.summarizeButton.setAttribute('aria-pressed', String(Boolean(active?.sum?.run)));
  els.summaryAgain.textContent = running ? 'Stop' : sum?.summary || sum?.outcome ? 'Summarize again' : 'Summarize';
  els.summaryAgain.disabled = !running && !(sum?.loaded && docs.includes(panelDoc));
  els.summaryRead.textContent = readingIt ? 'Stop reading' : 'Read aloud';
  els.summaryRead.setAttribute('aria-pressed', String(readingIt));
  els.summaryRead.disabled = !readingIt && !summaryShown?.markdown;
  els.summaryCopy.disabled = !summaryShown?.markdown;
  els.summaryOpen.disabled = !summaryShown?.markdown;
  els.summaryText.setAttribute('aria-busy', String(running));
  updateSummarizeTitle();
  updateSummaryReadTitle();
}

// The panel's Read aloud says what it will do, as the toolbar's does.
function updateSummaryReadTitle() {
  let title = 'Read the summary aloud';
  if (reading?.summary && reading.summary === summaryShown) title = 'Stop reading';
  else if (summarySelectionBlocks()) title = 'Read the selected part of the summary aloud';
  els.summaryRead.title = title;
}

// The panel's Read aloud: the summary (or the part selected in it), or stop.
function toggleSummaryReading() {
  if (reading?.summary && reading.summary === summaryShown) stopReading();
  else readSummary();
}

// The summary as the preview would show it. While it is being written
// (follow), the panel follows it down, unless the reader has scrolled up.
function showSummaryText(markdown, { follow = false } = {}) {
  const body = els.summaryBody;
  const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 32;
  els.summaryText.replaceChildren(renderMarkdown(markdown));
  if (follow && atEnd) body.scrollTop = body.scrollHeight;
}

function queueSummaryText() {
  if (summaryFrame) return;
  summaryFrame = requestAnimationFrame(() => {
    summaryFrame = 0;
    const run = panelDoc?.sum?.run;
    if (run && !els.summaryPanel.hidden) showSummaryText(run.text, { follow: true });
  });
}

// When a summary was made: "14:02" today, "7 Dec, 14:02" this year, else with the year.
function summaryTime(at) {
  const date = new Date(at);
  const now = new Date();
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return time;
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return `${day}, ${time}`;
}

// The status line under a summary: who wrote it and when, and whether it
// still is what asking again would give.
function showSummaryLine() {
  const sum = panelDoc?.sum;
  const s = summaryShown;
  if (!sum || !s || s !== sum.summary) return;
  const words = [s.label, summaryTime(s.at), s.instructions && "with this document's instructions", s.note, sum.stale];
  setSummaryStatus(s.note ? 'bad' : sum.stale ? '' : 'good', words.filter(Boolean).join(' · '));
}

/**
 * Shows panelDoc's state in the panel: a summary on its way, the last one
 * (kept), what came before Stop, a failure, or none yet. A new document in
 * the panel starts at the top.
 */
let panelShowing = null; // the document the panel showed last
function renderPanel() {
  const doc = panelDoc;
  if (!doc) return;
  const sum = sumOf(doc);
  if (panelShowing !== doc) {
    panelShowing = doc;
    els.summaryBody.scrollTop = 0;
  }
  if (els.summaryInstructionsText.value !== sum.instructions) els.summaryInstructionsText.value = sum.instructions; // else its undo stays
  els.summaryInstructionsText.readOnly = !sum.loaded;
  showInstructionsPreview();

  const { run, outcome } = sum;
  summaryShown = run ? null : outcome ? outcome.stopped ?? null : sum.summary;
  labelPanel();
  els.summaryPlan.hidden = true;
  if (run) {
    showSummaryText(run.text, { follow: true });
    setSummaryStatus('busy', 'Writing the summary…');
    els.summaryPlan.hidden = !usingChatgptPlan();
  } else if (outcome?.stopped) {
    showSummaryText(outcome.stopped.markdown);
    setSummaryStatus('', outcome.stopped.markdown ? 'Stopped before the end.' : 'Stopped.');
  } else if (outcome) {
    els.summaryText.replaceChildren(); // a refusal part way: nothing of it is kept
    setSummaryStatus('bad', outcome.error, outcome.action);
  } else if (sum.summary) {
    showSummaryText(sum.summary.markdown);
    els.summaryPlan.hidden = !sum.summary.plan;
    showSummaryLine();
    checkSummaryFresh(doc);
  } else {
    els.summaryText.replaceChildren();
    setSummaryStatus('', sum.loaded ? 'Not summarized yet.' : '');
  }
  updateSummaryControls();
}

// The panel's title: "of name.md", or "of a passage in name.md".
function labelPanel() {
  const doc = panelDoc;
  const sum = doc?.sum;
  if (!sum) return;
  const part = sum.run ? sum.run.source.part : sum.outcome ? sum.outcome.source.part : Boolean(sum.summary?.part);
  els.summarySource.textContent = part ? `of a passage in ${doc.name}` : `of ${doc.name}`;
  els.summarySource.title = els.summarySource.textContent;
}

// The panel, open, about doc (once what MD++ keeps for it is in).
async function showPanelFor(doc) {
  if (!doc) return;
  const sum = sumOf(doc);
  if (panelDoc !== doc) keepPendingInstructions();
  panelDoc = doc;
  els.summaryPanel.hidden = false;
  renderPanel();
  if (sum.loaded) return;
  await sum.ready;
  if (panelDoc === doc && !els.summaryPanel.hidden) renderPanel();
}

// Another tab in front: the panel, if open, shows that one's.
function panelFollows(doc) {
  if (!canSummarize) return;
  if (els.summaryPanel.hidden) updateSummaryControls();
  else showPanelFor(doc);
}

// Is the kept summary on show still what asking again would give? Says so
// on its status line if not.
async function checkSummaryFresh(doc) {
  const sum = sumOf(doc);
  const s = sum.summary;
  if (!s || sum.run || sum.outcome || (s.part && !s.passage)) return;
  const now = await api.summaryStamp(s.part ? s.passage : doc.editor.value, { part: s.part, instructions: sum.instructions.trim() });
  if (!now || sum.summary !== s) return;
  let stale = '';
  if (!s.part && now.textStamp !== s.textStamp) stale = 'The document has changed since.';
  else if (now.stamp !== s.stamp) stale = 'Made with other settings or instructions.';
  if (stale === sum.stale) return;
  sum.stale = stale;
  if (panelDoc === doc && summaryShown === s) showSummaryLine();
}

let freshTimer = 0;
function queueSummaryFresh() {
  clearTimeout(freshTimer);
  freshTimer = setTimeout(() => {
    if (panelDoc && !els.summaryPanel.hidden) checkSummaryFresh(panelDoc);
  }, 600);
}

// What to summarize: { doc, name, part (a selection), text }, or null.
function summarySource({ whole = false } = {}) {
  if (!active) return null;
  const selected = whole ? null : currentSelection();
  return {
    doc: active,
    name: active.name,
    part: Boolean(selected),
    text: selected ? selected.markdown ?? selected.text : active.editor.value,
  };
}

/**
 * Summarizes source (summarySource()) in the panel. The whole document,
 * summarized before from the same text, settings and instructions: that
 * summary again, unless fresh. A summary of the document already on its way
 * is stopped first.
 */
async function summarize(source, { fresh = false } = {}) {
  if (!canSummarize || !source) return;
  if (!source.text.trim()) {
    showStatus(source.part ? 'The selection has no text to summarize.' : 'This document has no text to summarize.');
    return;
  }
  const { doc } = source;
  const sum = sumOf(doc);
  await sum.ready;
  keepPendingInstructions();
  const instructions = sum.instructions.trim();

  const kept = sum.summary;
  if (!fresh && !source.part && kept && !kept.part && !sum.run) {
    const now = await api.summaryStamp(source.text, { part: false, instructions });
    if (now?.stamp === kept.stamp && sum.summary === kept && !sum.run) {
      const already = !els.summaryPanel.hidden && panelDoc === doc && summaryShown === kept;
      sum.outcome = null;
      sum.stale = '';
      if (already) showStatus('This summary is up to date. Summarize again asks for a new one.');
      if (active === doc) showPanelFor(doc);
      return;
    }
  }

  if (sum.run) api.stopSummary(sum.run.id); // replaced: its end is dropped
  if (reading?.summary && (reading.summary === sum.summary || reading.summary === sum.outcome?.stopped)) stopReading();
  const run = { id: ++summaryRun, doc, source, text: '', instructions: Boolean(instructions) };
  summaryRuns.set(run.id, run);
  sum.run = run;
  sum.outcome = null;
  sum.stale = '';
  if (active === doc) showPanelFor(doc);
  else updateSummaryControls();

  const result = await api.summarize(run.id, source.text, { name: source.name, part: source.part, instructions });
  summaryRuns.delete(run.id);
  if (sum.run !== run) return; // replaced, or dropped (the panel closed)
  sum.run = null;
  const basis = { part: source.part, text: source.text };
  if (result?.ok) {
    sum.summary = {
      markdown: result.text,
      label: result.label,
      at: Date.now(),
      part: source.part,
      passage: source.part ? source.text : '',
      stamp: result.stamp,
      textStamp: result.textStamp,
      instructions: run.instructions,
      plan: Boolean(result.plan),
      note: result.note ?? '',
    };
    keepSum(doc, { summary: sum.summary });
  } else if (result?.cancelled) {
    sum.outcome = { source: basis, stopped: { markdown: run.text.trim(), part: source.part, passage: basis.part ? basis.text : '' } };
  } else {
    const settingsAction = /Summary Settings/.test(result?.error ?? '') ? { label: 'Summary Settings…', run: showSummarySettings } : null;
    sum.outcome = { source: basis, error: result?.error ?? "The summary couldn't be made.", action: result?.action ?? settingsAction };
  }
  if (panelDoc === doc && !els.summaryPanel.hidden) renderPanel();
  else updateSummaryControls();
}

// The toolbar button and the menu's Summarize: start, or stop the active tab's on its way.
function toggleSummary() {
  const run = active?.sum?.run;
  if (run) api.stopSummary(run.id); // it then ends as stopped
  else summarize(summarySource());
}

// The panel's button: Stop; or again: a passage as it was, else the
// document as it is now; or the first summary.
function summarizeAgain() {
  const doc = panelDoc;
  if (!doc) return;
  const sum = sumOf(doc);
  if (sum.run) {
    api.stopSummary(sum.run.id);
    return;
  }
  if (!docs.includes(doc)) return;
  const basis = sum.outcome?.source ?? (sum.summary ? { part: sum.summary.part, text: sum.summary.passage } : null);
  const passage = basis?.part && basis.text ? basis.text : null;
  summarize({ doc, name: doc.name, part: Boolean(passage), text: passage ?? doc.editor.value }, { fresh: true });
}

// × (or Escape): the panel goes, and so do the summaries on their way.
function closeSummary() {
  for (const run of summaryRuns.values()) {
    if (run.doc.sum?.run === run) run.doc.sum.run = null; // its end is dropped
  }
  summaryRuns.clear();
  api.stopSummary();
  if (reading?.summary) stopReading();
  keepPendingInstructions();
  els.summaryPanel.hidden = true;
  updateSummaryControls();
  focusActive();
}

async function copySummary() {
  if (!summaryShown?.markdown) return;
  try {
    await navigator.clipboard.writeText(summaryShown.markdown);
    showStatus('Copied the summary as Markdown.');
  } catch {
    showStatus("The summary couldn't be copied.");
  }
}

// A new tab with the summary, under a heading that says what it summarizes.
async function openSummary() {
  const shown = summaryShown;
  const of = panelDoc;
  if (!shown?.markdown || !of) return;
  await actions.new();
  const doc = active;
  if (!doc || doc.editor.value !== '' || doc.filePath) return;
  const what = shown.part ? `a passage in ${of.name}` : of.name;
  replaceText(doc, `# Summary of ${what}\n\n${shown.markdown}\n`);
  focusActive();
}

if (!canSummarize) els.summarizeButton.hidden = true;
els.summaryAgain.addEventListener('click', summarizeAgain);
els.summaryRead.addEventListener('mousedown', (event) => event.preventDefault()); // a selection in the summary stays
els.summaryRead.addEventListener('click', toggleSummaryReading);
els.summaryCopy.addEventListener('click', copySummary);
els.summaryOpen.addEventListener('click', openSummary);
els.summaryClose.addEventListener('click', closeSummary);
els.summarySettingsButton.addEventListener('click', () => showSummarySettings());
els.summaryPanel.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeSummary();
});
// Selecting in the summary: the read buttons then read that part.
els.summaryText.addEventListener('pointerdown', () => {
  lastArea = 'summary';
  updateReadTitle();
});
// Links in a summary: web links open in the browser; nothing else is followed.
els.summaryText.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link) return;
  event.preventDefault();
  try {
    const url = new URL(link.getAttribute('href'));
    if (['http:', 'https:', 'mailto:'].includes(url.protocol)) api.openExternal(url.href);
  } catch {
    /* not a full address */
  }
});
api.onSummaryDelta?.((id, delta) => {
  const run = summaryRuns.get(id);
  if (!run || typeof delta !== 'string') return;
  run.text += delta;
  if (run.doc === panelDoc && run.doc.sum?.run === run) queueSummaryText();
});
api.onSummaryRestart?.((id) => {
  const run = summaryRuns.get(id);
  if (!run) return;
  run.text = '';
  if (run.doc === panelDoc && run.doc.sum?.run === run) queueSummaryText();
});
// "Manage usage" (ChatGPT's usage settings), wherever it is offered.
document.addEventListener('click', (event) => {
  if (event.target.closest('[data-usage]')) api.openExternal(summarySetup?.usageUrl ?? 'https://chatgpt.com/settings/usage');
});

// A document's own instructions for its summaries: the panel's "Instructions
// for this document", sent with each summary of it or of a passage in it
// (src/summarize.js puts them in the prompt). Kept with its summary (above);
// Save As takes both to the new name.
let instructionsPending = null; // the document whose instructions wait to be kept
let instructionsTimer = 0;

function keepPendingInstructions() {
  clearTimeout(instructionsTimer);
  const doc = instructionsPending;
  instructionsPending = null;
  if (doc?.sum) keepSum(doc, { instructions: doc.sum.instructions });
}

// Folded away, the instructions show on their line, as far as they fit.
function showInstructionsPreview() {
  const text = els.summaryInstructionsText.value.trim().replace(/\s+/g, ' ');
  els.summaryInstructionsPreview.textContent = text || 'None';
  els.summaryInstructionsPreview.classList.toggle('is-none', !text);
}

// File > Summary Instructions…: the panel, open at the active tab's instructions.
async function editSummaryInstructions() {
  if (!canSummarize || !active) return;
  const doc = active;
  els.summaryInstructions.open = true;
  await showPanelFor(doc);
  if (panelDoc === doc && !els.summaryPanel.hidden) els.summaryInstructionsText.focus();
}

els.summaryInstructionsText.addEventListener('input', () => {
  const doc = panelDoc;
  if (!doc) return;
  const sum = sumOf(doc);
  if (instructionsPending && instructionsPending !== doc) keepPendingInstructions();
  sum.instructions = els.summaryInstructionsText.value; // the next summary has them at once
  sum.edited = true;
  showInstructionsPreview();
  instructionsPending = doc;
  clearTimeout(instructionsTimer);
  instructionsTimer = setTimeout(keepPendingInstructions, 400);
  queueSummaryFresh();
});
els.summaryInstructionsText.addEventListener('change', keepPendingInstructions); // on leaving the field
els.summaryInstructionsText.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    keepPendingInstructions();
    summarizeAgain(); // or Summarize, or Stop: as the button below
  }
});
els.summaryInstructions.addEventListener('toggle', () => {
  try {
    localStorage.setItem('summaryInstructionsOpen', String(els.summaryInstructions.open)); // for next time
  } catch {
    /* not kept */
  }
});
window.addEventListener('pagehide', keepPendingInstructions);

// The panel's width: its left edge drags, or the arrow keys move it (Shift:
// further); a double-click or Enter goes back to the usual width. Kept for
// next time. styles.css keeps the same limits as the window changes size.
const SUMMARY_MIN_WIDTH = 260; // px
const DOCUMENT_MIN_WIDTH = 360; // what the panel leaves of the window, at least
let summaryWidth = null; // px, or null: the usual width

const usualSummaryWidth = () => Math.min(460, Math.max(300, window.innerWidth * 0.32));
const widestSummary = () => Math.max(SUMMARY_MIN_WIDTH, window.innerWidth - DOCUMENT_MIN_WIDTH);

function setSummaryWidth(width, { remember = true } = {}) {
  summaryWidth = Number.isFinite(width) ? Math.round(Math.min(widestSummary(), Math.max(SUMMARY_MIN_WIDTH, width))) : null;
  if (summaryWidth === null) els.summaryPanel.style.removeProperty('--summary-width');
  else els.summaryPanel.style.setProperty('--summary-width', `${summaryWidth}px`);
  els.summaryResizer.setAttribute('aria-valuemin', String(SUMMARY_MIN_WIDTH));
  els.summaryResizer.setAttribute('aria-valuemax', String(Math.round(widestSummary())));
  els.summaryResizer.setAttribute('aria-valuenow', String(Math.round(summaryWidth ?? usualSummaryWidth())));
  if (!remember) return;
  try {
    if (summaryWidth === null) localStorage.removeItem('summaryWidth');
    else localStorage.setItem('summaryWidth', String(summaryWidth));
  } catch {
    /* storage unavailable: the width just won't be remembered */
  }
}

els.summaryResizer.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  els.summaryResizer.setPointerCapture(event.pointerId);
  document.body.classList.add('resizing');
  const startX = event.clientX;
  const startWidth = els.summaryPanel.getBoundingClientRect().width;
  let width = startWidth;
  let frame = 0;

  const move = (e) => {
    width = startWidth + (startX - e.clientX); // leftwards: wider
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => setSummaryWidth(width, { remember: false }));
  };
  const end = () => {
    cancelAnimationFrame(frame);
    els.summaryResizer.removeEventListener('pointermove', move);
    els.summaryResizer.removeEventListener('pointerup', end);
    els.summaryResizer.removeEventListener('pointercancel', end);
    document.body.classList.remove('resizing');
    setSummaryWidth(width);
  };
  els.summaryResizer.addEventListener('pointermove', move);
  els.summaryResizer.addEventListener('pointerup', end);
  els.summaryResizer.addEventListener('pointercancel', end);
});

els.summaryResizer.addEventListener('dblclick', () => setSummaryWidth(null));

els.summaryResizer.addEventListener('keydown', (event) => {
  const step = event.shiftKey ? 64 : 16;
  const now = els.summaryPanel.getBoundingClientRect().width;
  const moves = { ArrowLeft: now + step, ArrowRight: now - step, Home: widestSummary(), End: SUMMARY_MIN_WIDTH, Enter: null };
  if (!Object.hasOwn(moves, event.key)) return;
  event.preventDefault();
  setSummaryWidth(moves[event.key]);
});

// ---------------------------------------------------------------------------
// Summary Settings (File > Summary Settings, or the panel's sliders icon).
// As Read Aloud Settings: each change is saved at once, the text fields when
// they lose the focus; data-summary says where a field's value is kept.

const summaryChecked = new Map(); // "provider:auth" -> the last check's lists
let sumCheckRun = 0;
let claudeSignInStarted = false; // look again when MD++ gets the focus back

// A setting's value as its field shows it (the prompt: the default, if not changed).
function summaryValue(path) {
  const value = path.split('.').reduce((v, name) => v?.[name], summarySetup?.settings);
  return path === 'prompt' ? value || summarySetup?.prompt?.default || '' : value;
}

// Which check's lists a model field takes its choices from.
function modelListKey(path) {
  const [section, name] = path.split('.');
  if (section === 'chatgpt') return name === 'keyModel' ? 'chatgpt:key' : 'chatgpt:account';
  return `${section}:${summarySetup.settings[section].auth ?? ''}`;
}

function summaryChoices(path) {
  const { providers, auths, lengths } = summarySetup;
  if (path === 'provider') return providers;
  if (path === 'length') return lengths;
  const [section, name] = path.split('.');
  if (name === 'auth') return auths[section];
  const lists = summaryChecked.get(modelListKey(path))?.lists;
  const first = lists?.fallback;
  const fallback = {
    'chatgpt.model': first ? `ChatGPT's first choice (${first})` : "ChatGPT's first choice",
    'chatgpt.keyModel': first ? `The newest GPT model (${first})` : 'The newest GPT model',
    'claude.model': `${first || 'Claude Opus 5.5'} (default)`,
    'vllm.model': first ? `The server's model (${first})` : "The server's model",
  }[path];
  return [['', fallback], ...(lists?.models ?? []).map((m) => [m.id, m.label])];
}

function showAccounts() {
  const { chatgpt, claude } = summarySetup;
  const who = chatgpt.email || chatgpt.name;
  let text = 'Not signed in.';
  if (chatgpt.waiting) text = 'Waiting for you to sign in in the browser…';
  else if (chatgpt.signedIn) text = `${who ? `Signed in as ${who}` : 'Signed in'}${chatgpt.plan ? '.' : ', without plan use.'}`;
  els.chatgptAccount.textContent = text;
  els.chatgptSignIn.hidden = chatgpt.waiting || (chatgpt.signedIn && chatgpt.plan);
  els.chatgptCancel.hidden = !chatgpt.waiting;
  els.chatgptSignOut.hidden = chatgpt.waiting || !chatgpt.signedIn;
  els.chatgptAnother.hidden = chatgpt.waiting || !chatgpt.registered;

  els.claudeAccount.textContent = claude.signedIn
    ? `Signed in${claude.profile === 'default' ? '' : ` (profile ${claude.profile})`}.`
    : 'Not signed in.';
  els.claudeSignIn.textContent = claude.signedIn ? 'Sign in again…' : 'Sign in…';
}

// Shows the saved values (also after a save, which may tidy them up).
function showSummarySettingsValues() {
  const { settings } = summarySetup;
  for (const section of els.sumProviders) section.hidden = section.dataset.summaryProvider !== settings.provider;
  for (const block of els.sumAuths) {
    const section = block.closest('[data-summary-provider]').dataset.summaryProvider;
    block.hidden = block.dataset.summaryAuth !== settings[section].auth;
  }
  for (const field of els.sumFields) {
    if (field.tagName === 'SELECT') continue;
    const value = summaryValue(field.dataset.summary) ?? '';
    if (field.value !== value) field.value = value; // a textarea's undo stays
  }
  showPromptExample();
  fillSummaryChoices();
  showAccounts();
}

// The whole prompt as it would go out now: the system prompt, then the message.
function showPromptExample() {
  const example = summarySetup?.prompt?.example;
  els.sumPromptExample.textContent = example ? `System\n──────\n${example.system}\n\nMessage\n───────\n${example.user}` : '';
  els.sumPromptDefault.hidden = !summarySetup?.settings.prompt; // already the default
}

// The lists of what shows (the others wait until they're shown).
function fillSummaryChoices() {
  for (const field of els.sumFields) {
    if (field.tagName !== 'SELECT' || field.closest('[hidden]')) continue;
    fillSelect(field, summaryChoices(field.dataset.summary), summaryValue(field.dataset.summary) ?? '');
  }
}

function setSumStatus(stateName, text) {
  els.sumStatus.dataset.state = stateName;
  els.sumStatus.textContent = text;
}

async function checkSummaryService() {
  const run = ++sumCheckRun;
  setSumStatus('busy', 'Checking…');
  const result = await api.checkSummaryService();
  if (run !== sumCheckRun || !result) return;
  if (result.lists) summaryChecked.set(`${result.provider}:${result.auth}`, result);
  setSumStatus(result.good ? 'good' : 'bad', result.text);
  fillSummaryChoices();
}

async function saveSummaryField(field) {
  const path = field.dataset.summary;
  const value = field.value;
  if (value.trim() === String(summaryValue(path) ?? '').trim()) return;
  const next = await api.updateSummarySettings(patchFor(path, value));
  if (next) summarySetup = next;
  queueSummaryFresh(); // the summary on show: made with these settings?
  showSummarySettingsValues(); // a failed save puts the old value back
  if (next && els.sumDialog.open && /^(provider|\w+\.(auth|key|url))$/.test(path)) checkSummaryService();
}

async function showSummarySettings() {
  if (!canSummarize || els.sumDialog.open) return;
  await loadSummarySettings();
  if (!summarySetup) return;
  showSummarySettingsValues();
  setSumStatus('', '');
  els.sumDialog.showModal();
  checkSummaryService();
}

// Continue with ChatGPT: the browser opens; MD++ waits for it (Cancel stops).
async function signInWithChatgpt({ another = false } = {}) {
  summarySetup.chatgpt.waiting = true;
  showAccounts();
  setSumStatus('busy', 'Sign in to ChatGPT in the browser, then come back here.');
  const result = await api.summarySignIn('chatgpt', { another });
  if (!result) return;
  summarySetup = result;
  showAccounts();
  if (result.good) {
    summaryChecked.delete('chatgpt:account');
    checkSummaryService();
    if (result.chatgpt.plan && !result.chatgpt.welcomed) {
      result.chatgpt.welcomed = true;
      els.chatgptWelcome.showModal();
    }
  } else {
    setSumStatus(result.cancelled ? '' : 'bad', result.cancelled ? '' : result.text);
  }
}

async function signOutOfChatgpt() {
  const result = await api.summarySignOut('chatgpt');
  if (!result) return;
  summarySetup = result;
  summaryChecked.delete('chatgpt:account');
  showSummarySettingsValues();
  setSumStatus('', result.text ?? '');
}

// Claude: Anthropic's `ant auth login` in a console window of its own.
async function signInToClaude() {
  const result = await api.summarySignIn('claude');
  if (!result) return;
  summarySetup = result;
  showAccounts();
  claudeSignInStarted = result.good;
  setSumStatus(result.good ? 'busy' : 'bad', result.text);
}

for (const field of els.sumFields) field.addEventListener('change', () => saveSummaryField(field));
els.sumCheck.addEventListener('click', checkSummaryService);
els.sumPromptDefault.addEventListener('click', async () => {
  const next = await api.updateSummarySettings({ prompt: '' });
  if (next) summarySetup = next;
  showSummarySettingsValues();
  queueSummaryFresh();
});
els.chatgptSignIn.addEventListener('click', () => signInWithChatgpt());
els.chatgptAnother.addEventListener('click', () => signInWithChatgpt({ another: true }));
els.chatgptCancel.addEventListener('click', () => api.cancelSummarySignIn());
els.chatgptSignOut.addEventListener('click', signOutOfChatgpt);
els.claudeSignIn.addEventListener('click', signInToClaude);
els.chatgptWelcome.addEventListener('close', () => api.summaryWelcomed());
els.sumDialog.addEventListener('close', () => {
  for (const field of els.sumFields) if (field.tagName !== 'SELECT') saveSummaryField(field); // typed in, then Done or Enter
  sumCheckRun += 1; // a check still running has nothing to show
  claudeSignInStarted = false;
  focusActive();
});
// Back from the console window where Claude's sign-in ran: look again.
window.addEventListener('focus', async () => {
  if (!claudeSignInStarted || !els.sumDialog.open) return;
  await loadSummarySettings();
  showAccounts();
  checkSummaryService();
});

// ---------------------------------------------------------------------------
// Editing helpers (all act on the active tab's editor)

// execCommand keeps the textarea's native undo stack intact.
function insertText(text) {
  const { editor } = active;
  if (!document.execCommand('insertText', false, text)) {
    editor.setRangeText(text, editor.selectionStart, editor.selectionEnd, 'end');
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function canEdit() {
  if (!active || state.view === 'preview') return false;
  if (document.activeElement === els.summaryInstructionsText) return false; // Ctrl+B there isn't for the document
  if (els.findBar.contains(document.activeElement)) return false; // nor in Find's fields
  active.editor.focus();
  return true;
}

function toggleWrap(marker, placeholder) {
  if (!canEdit()) return;
  const { editor } = active;
  const { selectionStart: start, selectionEnd: end, value } = editor;
  const selected = value.slice(start, end);
  const m = marker.length;

  // Already wrapped: unwrap.
  if (value.slice(start - m, start) === marker && value.slice(end, end + m) === marker) {
    editor.setSelectionRange(start - m, end + m);
    insertText(selected);
    editor.setSelectionRange(start - m, end - m);
    return;
  }

  const text = selected || placeholder;
  insertText(marker + text + marker);
  editor.setSelectionRange(start + m, start + m + text.length);
}

function insertLink() {
  if (!canEdit()) return;
  const { editor } = active;
  const { selectionStart: start, selectionEnd: end, value } = editor;
  const selected = value.slice(start, end);
  const selectedIsUrl = /^https?:\/\/\S+$/.test(selected);
  const label = selectedIsUrl || !selected ? 'link text' : selected;
  const url = selectedIsUrl ? selected : 'https://';

  insertText(`[${label}](${url})`);
  // Select whichever part still needs typing.
  if (selected && !selectedIsUrl) {
    const urlStart = start + label.length + 3;
    editor.setSelectionRange(urlStart, urlStart + url.length);
  } else {
    editor.setSelectionRange(start + 1, start + 1 + label.length);
  }
}

// Tab / Shift+Tab: indent or outdent the selected lines.
function indentLines(outdent) {
  const { editor } = active;
  const { selectionStart: start, selectionEnd: end, value } = editor;
  if (!outdent && start === end) {
    insertText(INDENT);
    return;
  }

  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  // A selection that ends right after a newline doesn't include the next line.
  const lastChar = end > start && value[end - 1] === '\n' ? end - 1 : end;
  let lineEnd = value.indexOf('\n', lastChar);
  if (lineEnd === -1) lineEnd = value.length;

  let firstDelta = 0;
  let totalDelta = 0;
  const lines = value.slice(lineStart, lineEnd).split('\n').map((line, i) => {
    const next = outdent ? line.replace(/^(?: {1,2}|\t)/, '') : INDENT + line;
    const delta = next.length - line.length;
    if (i === 0) firstDelta = delta;
    totalDelta += delta;
    return next;
  });
  if (totalDelta === 0) return;

  editor.setSelectionRange(lineStart, lineEnd);
  insertText(lines.join('\n'));
  const newStart = Math.max(lineStart, start + firstDelta);
  editor.setSelectionRange(newStart, start === end ? newStart : end + totalDelta);
}

// Enter inside a list or quote continues it; Enter on an empty item ends it.
const LIST_ITEM = /^(\s*)(?:([-*+])|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?|^(\s*>\s?)/;

function continueList() {
  const { editor } = active;
  const { selectionStart: start, selectionEnd: end, value } = editor;
  if (start !== end) return false;

  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const line = value.slice(lineStart, start);
  const match = line.match(LIST_ITEM);
  if (!match) return false;

  const prefix = match[0];
  let lineEnd = value.indexOf('\n', start);
  if (lineEnd === -1) lineEnd = value.length;
  if (value.slice(lineStart, lineEnd).trim() === prefix.trim()) {
    // Empty item: remove the marker instead of adding another one.
    editor.setSelectionRange(lineStart, lineEnd);
    insertText('');
    // Chromium leaves the caret at the end of the previous line here.
    editor.setSelectionRange(lineStart, lineStart);
    return true;
  }

  let next;
  if (match[7] !== undefined) {
    next = match[7]; // blockquote
  } else {
    const [, indent, bullet, number, delimiter, space, task] = match;
    const marker = bullet ?? `${Number(number) + 1}${delimiter}`;
    next = indent + marker + space + (task ? '[ ] ' : '');
  }
  insertText('\n' + next);
  return true;
}

// The editors come and go with their tabs, so listen on the pane.
els.editorPane.addEventListener('keydown', (event) => {
  if (event.target !== active?.editor) return;
  if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === 'Tab') {
    event.preventDefault();
    indentLines(event.shiftKey);
  } else if (event.key === 'Enter' && !event.shiftKey) {
    if (continueList()) event.preventDefault();
  }
});

els.editorPane.addEventListener('input', (event) => {
  const doc = docs.find((d) => d.editor === event.target);
  if (!doc) return;
  updateDirty(doc);
  if (doc === active) scheduleRender();
  if (doc === panelDoc && doc.sum?.summary) queueSummaryFresh();
});

// ---------------------------------------------------------------------------
// Find (Ctrl+F) and Replace (Ctrl+R)
//
// A bar over the document's top right corner. In Editor and Split it looks
// through the Markdown: the editor marks every match under its text (in a
// copy of the text behind the transparent textarea, wrapped as the editor
// wraps it), the match it is on is also the editor's selection, and the
// preview marks what it shows of them (CSS highlights). In Preview only it
// looks through the text the preview shows. Replacing edits the Markdown, so
// from Preview only the editor comes back first.

const MAX_MATCHES = 10_000; // past this, the count says "10,000+"
const canHighlight = typeof Highlight === 'function' && Boolean(window.CSS?.highlights);

const find = {
  open: false,
  query: '',
  replacement: '',
  matchCase: false,
  wholeWord: false,
  regex: false,
  error: false, // the regular expression doesn't compile
  mode: 'source', // 'source' (the Markdown) or 'preview' (the text shown, in Preview only)
  matches: [], // source: { start, end, match }; preview: Ranges
  capped: false,
  shown: [], // in Split, the preview's matches (Ranges), only marked
  current: -1, // the index of the match it is on, or -1
  // Where looking starts: an offset of the Markdown, or in Preview only a
  // height in the preview (its scrollTop then).
  origin: 0,
  doc: null, // what was looked through: the tab, its text, the layout
  text: '',
  view: '',
  note: '', // "Replaced 3", until the next search
};

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The search as a regular expression (global, ^ and $ at each line), or null
// when there is nothing to look for or it doesn't compile.
function findPattern() {
  find.error = false;
  if (!find.query) return null;
  const source = find.regex ? find.query : escapeRegExp(find.query);
  const flags = `gm${find.matchCase ? '' : 'i'}`;
  // With u (\p{L} and the like), else without (where u is stricter: \-, {).
  for (const unicode of ['u', '']) {
    try {
      return new RegExp(source, flags + unicode);
    } catch {
      /* try the next */
    }
  }
  find.error = true;
  return null;
}

const isWordChar = (ch) => ch !== undefined && (ch === '_' || WORD_CHAR.test(ch));

// Whole words only: a match that begins or ends inside a word doesn't count.
function standsAlone(text, start, end) {
  if (start === end) return true;
  if (isWordChar(text[start]) && isWordChar(text[start - 1])) return false;
  return !(isWordChar(text[end - 1]) && isWordChar(text[end]));
}

// The pattern's matches in text, in order: { start, end, match (exec's) }.
// Empty ones (^, \b) only with allowEmpty; capped: there were more than limit.
function matchesIn(text, pattern, { limit = MAX_MATCHES, allowEmpty = true } = {}) {
  const found = [];
  let capped = false;
  let match;
  pattern.lastIndex = 0;
  while ((match = pattern.exec(text))) {
    const start = match.index;
    const end = start + match[0].length;
    if (start === end) pattern.lastIndex = start + (pattern.unicode && text.codePointAt(start) > 0xffff ? 2 : 1);
    if ((start === end && !allowEmpty) || (find.wholeWord && !standsAlone(text, start, end))) {
      if (start !== end) pattern.lastIndex = start + 1; // a whole word may still start further in
      continue;
    }
    if (found.length >= limit) {
      capped = true;
      break;
    }
    found.push({ start, end, match });
  }
  return { found, capped };
}

// The point where the character before index ends (textPointAt gives where
// the one at index starts: at a node's end, the start of the next node).
function textEndAt(nodes, index) {
  let rest = index;
  for (const node of nodes) {
    if (rest <= node.data.length) return { node, offset: rest };
    rest -= node.data.length;
  }
  const last = nodes.at(-1);
  return { node: last, offset: last.data.length };
}

// The pattern in the text the preview shows, as Ranges in order: block by
// block (a match doesn't run from one into the next), formulas left out.
function previewMatches(pattern) {
  const ranges = [];
  let capped = false;
  for (const block of els.preview.children) {
    const nodes = shownTextNodes(block);
    if (!nodes.length) continue;
    const text = nodes.map((node) => node.data).join('');
    const result = matchesIn(text, pattern, { limit: MAX_MATCHES - ranges.length, allowEmpty: false });
    for (const { start, end } of result.found) {
      const from = textPointAt(nodes, start);
      const to = textEndAt(nodes, end);
      const range = document.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      ranges.push(range);
    }
    if (result.capped) {
      capped = true;
      break;
    }
  }
  return { found: ranges, capped };
}

// How far down the preview a Range is (as a scrollTop with it at the top).
function previewTop(range) {
  const pane = els.previewPane;
  return range.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientTop + pane.scrollTop;
}

// The first match at or after the origin (else the first): an index, or -1.
function firstFromOrigin() {
  const { matches } = find;
  if (!matches.length) return -1;
  let low = 0;
  let high = matches.length;
  const after = find.mode === 'source' ? (m) => m.start >= find.origin : (m) => previewTop(m) >= find.origin - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (after(matches[middle])) high = middle;
    else low = middle + 1;
  }
  return low < matches.length ? low : 0;
}

let findRefreshing = false;

// Looks again: the search, the document or the layout changed. With seek it
// goes to the first match from the origin (scrolling to it with reveal);
// otherwise it stays on the editor's selection if that is a match.
function refreshFind({ seek = false, reveal = true } = {}) {
  if (!find.open || findRefreshing) return;
  findRefreshing = true;
  try {
    if (active) renderIfStale(); // the preview as the text is now
  } finally {
    findRefreshing = false;
  }
  find.mode = state.view === 'preview' ? 'preview' : 'source';
  find.doc = active;
  find.text = active?.editor.value ?? '';
  find.view = state.view;
  const pattern = active ? findPattern() : null;
  if (!pattern) {
    find.matches = [];
    find.shown = [];
    find.capped = false;
  } else if (find.mode === 'source') {
    ({ found: find.matches, capped: find.capped } = matchesIn(find.text, pattern));
    find.shown = state.view === 'split' && canHighlight ? previewMatches(pattern).found : [];
  } else {
    ({ found: find.matches, capped: find.capped } = previewMatches(pattern));
    find.shown = find.matches;
  }
  if (seek) {
    find.current = firstFromOrigin();
    if (find.current >= 0) goToMatch({ reveal });
  } else if (find.mode === 'source') {
    const { selectionStart, selectionEnd } = active?.editor ?? {};
    find.current = find.matches.findIndex((m) => m.start === selectionStart && m.end === selectionEnd);
  } else {
    find.current = -1;
  }
  paintFind();
}

// The searched text, tab or layout has changed since.
const findStale = () => find.doc !== active || find.view !== state.view || (find.mode === 'source' && find.text !== active?.editor.value);

// Puts the document on the current match: the editor's selection on it, or
// in Preview only the preview scrolled to it.
function goToMatch({ reveal = true } = {}) {
  const match = find.matches[find.current];
  if (!match) return;
  if (find.mode === 'source') {
    const { editor } = active;
    editor.setSelectionRange(match.start, match.end);
    find.origin = match.start;
    if (reveal) revealInEditor(match);
  } else {
    if (reveal) revealInPreview(match);
    find.origin = previewTop(match);
  }
}

// Scrolls the editor to a match not in sight, a third of the way down.
function revealInEditor({ start, end }) {
  const { editor } = active;
  const [top, bottom] = editorTops(editor, [start, end]);
  const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 24;
  const clear = els.findBar.offsetHeight + 8; // under the bar
  if (top >= editor.scrollTop + clear && bottom + lineHeight <= editor.scrollTop + editor.clientHeight) return;
  scrollLead = 'editor'; // the preview follows
  editor.scrollTop = top - editor.clientHeight / 3;
}

function revealInPreview(range) {
  const pane = els.previewPane;
  const box = range.getBoundingClientRect();
  const area = pane.getBoundingClientRect();
  const clear = els.findBar.offsetHeight + 8;
  if (box.top >= area.top + clear && box.bottom <= area.bottom - 8) return;
  scrollLead = 'preview';
  pane.scrollTop += box.top - area.top - pane.clientHeight / 3;
}

// Next (1) or previous (-1) match: from the one it is on, else from the caret
// (or the top of the preview in sight).
function stepFind(direction) {
  if (!find.open || !active) return;
  if (findStale()) refreshFind();
  const n = find.matches.length;
  find.note = '';
  if (!n) {
    paintFind();
    return;
  }
  let index = find.current;
  if (index >= 0) {
    index = (index + direction + n) % n;
  } else if (find.mode === 'source') {
    const { selectionStart, selectionEnd } = active.editor;
    if (direction > 0) {
      index = find.matches.findIndex((m) => m.start >= selectionEnd);
      if (index < 0) index = 0;
    } else {
      index = find.matches.findLastIndex((m) => m.end <= selectionStart);
      if (index < 0) index = n - 1;
    }
  } else {
    find.origin = els.previewPane.scrollTop;
    index = firstFromOrigin();
    if (direction < 0) index = (index - 1 + n) % n;
  }
  find.current = index;
  goToMatch();
  paintFind();
}

// The marks in the editor: a copy of its text with each match in a <mark>,
// placed and scrolled as the editor is.
let findLayer = null;

function paintEditorMatches() {
  const show = find.open && active && find.mode === 'source' && state.view !== 'preview' && find.matches.length;
  if (!show) {
    if (findLayer) {
      findLayer.hidden = true;
      findLayer.replaceChildren();
    }
    return;
  }
  if (!findLayer) {
    findLayer = document.createElement('div');
    findLayer.className = 'find-layer';
    findLayer.setAttribute('aria-hidden', 'true');
    els.editorPane.prepend(findLayer);
  }
  const { editor } = active;
  const style = getComputedStyle(editor);
  for (const name of MIRRORED_STYLES) findLayer.style[name] = style[name];
  findLayer.style.left = `${editor.offsetLeft + editor.clientLeft}px`;
  findLayer.style.top = `${editor.offsetTop + editor.clientTop}px`;
  findLayer.style.width = `${editor.clientWidth}px`; // without the scroll bar
  findLayer.style.height = `${editor.clientHeight}px`;
  const text = editor.value;
  const fragment = document.createDocumentFragment();
  let at = 0;
  find.matches.forEach(({ start, end }, i) => {
    if (start > at) fragment.append(text.slice(at, start));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    if (i === find.current) mark.className = 'is-current';
    fragment.append(mark);
    at = end;
  });
  // A last empty line shows in a textarea, but not in a <div> without this.
  fragment.append(text.slice(at) + (text.endsWith('\n') ? '​' : ''));
  findLayer.replaceChildren(fragment);
  findLayer.hidden = false;
  findLayer.scrollTop = editor.scrollTop;
}

// The marks in the preview (Split and Preview only).
function paintPreviewMatches() {
  if (!canHighlight) return;
  CSS.highlights.delete('find-match');
  CSS.highlights.delete('find-current');
  if (!find.open || state.view === 'editor' || !find.shown.length) return;
  const current = find.mode === 'preview' ? find.matches[find.current] : shownCurrent();
  const all = new Highlight();
  for (const range of find.shown) if (range !== current) all.add(range);
  CSS.highlights.set('find-match', all);
  if (current) CSS.highlights.set('find-current', new Highlight(current));
}

// In Split, the preview's match that shows the editor's current one: the
// first at or after the place that shows its Markdown, in the same block.
function shownCurrent() {
  const match = find.matches[find.current];
  const point = match && previewPointAt(match.start);
  if (!point) return null;
  const element = point.node.nodeType === Node.ELEMENT_NODE ? point.node : point.node.parentElement;
  const block = element.closest('[data-source]');
  if (!block) return null;
  return find.shown.find((range) => block.contains(range.startContainer) && range.comparePoint(point.node, point.offset) <= 0) ?? null;
}

function showFindCount() {
  const n = find.matches.length;
  const count = (k) => numberFormat.format(k) + (find.capped && k === n ? '+' : '');
  let text = '';
  if (find.note) text = find.note;
  else if (find.error) text = 'Invalid pattern';
  else if (!find.query) text = '';
  else if (!n) text = 'No results';
  else if (find.current >= 0) text = `${numberFormat.format(find.current + 1)} of ${count(n)}`;
  else text = `${count(n)} ${n === 1 ? 'match' : 'matches'}`;
  els.findCount.textContent = text;
  els.findCount.dataset.state = find.error ? 'bad' : '';
  els.findText.setAttribute('aria-invalid', String(find.error));
  els.findPrevious.disabled = !n;
  els.findNext.disabled = !n;
  els.findReplaceOne.disabled = !n;
  els.findReplaceAll.disabled = !n;
}

function paintFind() {
  paintEditorMatches();
  paintPreviewMatches();
  showFindCount();
}

function showReplaceRow(shown) {
  els.findReplaceRow.hidden = !shown;
  els.findExpand.setAttribute('aria-expanded', String(shown));
  els.findExpand.setAttribute('aria-label', shown ? 'Hide Replace' : 'Show Replace');
  els.findExpand.title = shown ? 'Hide Replace' : 'Replace (Ctrl+R)';
}

// What is selected, to look for: in the editor, or in the preview if that is
// where the selection is (one line, not too long). Null for nothing.
function selectedForFind() {
  const usable = (text) => (text && !text.includes('\n') && text.length <= 200 ? text : null);
  const selection = window.getSelection();
  if (selection.rangeCount && !selection.isCollapsed && els.preview.contains(selection.anchorNode)) {
    return usable(selection.toString().trim());
  }
  if (state.view === 'preview') return null;
  const { editor } = active;
  const current = find.open && find.matches[find.current];
  if (current && current.start === editor.selectionStart && current.end === editor.selectionEnd) return null; // its own
  return usable(editor.value.slice(editor.selectionStart, editor.selectionEnd));
}

// Ctrl+F (find) and Ctrl+R (replace too). What is selected becomes the
// search; it starts from the caret (or the top of the preview in sight).
function openFind({ replace = false } = {}) {
  if (!active || document.querySelector('dialog[open]')) return;
  if (replace && state.view === 'preview') bringBackEditor();
  const inBar = find.open && els.findBar.contains(document.activeElement);
  const seed = inBar ? null : selectedForFind();
  const wasOpen = find.open;
  find.open = true;
  els.findBar.hidden = false;
  showReplaceRow(replace || (wasOpen && !els.findReplaceRow.hidden));
  if (seed) {
    find.query = find.regex ? escapeRegExp(seed) : seed;
    els.findText.value = find.query;
  }
  find.note = '';
  find.mode = state.view === 'preview' ? 'preview' : 'source';
  find.origin = find.mode === 'source' ? active.editor.selectionStart : els.previewPane.scrollTop;
  const field = replace && find.query ? els.findReplacement : els.findText;
  field.focus();
  field.select();
  refreshFind({ seek: true });
}

// F3 and Shift+F3: the bar opens (without the focus) with the last search.
function findAgain(direction) {
  if (!active || document.querySelector('dialog[open]')) return;
  if (!find.query) {
    openFind();
    return;
  }
  if (!find.open) {
    find.open = true;
    els.findBar.hidden = false;
    showReplaceRow(false);
    find.current = -1;
    refreshFind();
  }
  stepFind(direction);
}

// Esc: the bar closes and the document has the keyboard again, the match it
// was on selected.
function closeFind() {
  if (!find.open) return;
  const inBar = els.findBar.contains(document.activeElement);
  const range = find.mode === 'preview' ? find.matches[find.current] : null;
  find.open = false;
  els.findBar.hidden = true;
  find.matches = [];
  find.shown = [];
  paintFind();
  if (range) {
    els.previewPane.focus({ preventScroll: true });
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  } else if (inBar) {
    focusActive();
  }
}

// From Preview only, as for Edit Here: the editor beside the preview, or on
// its own in a window too narrow for both.
function bringBackEditor() {
  setView(roomForSplit.matches ? 'split' : 'editor', { focus: false });
}

// Replaces part of the editor's text as typing would (so one step for Undo),
// the keyboard focus staying where it was.
//
// Chromium's Redo gets an edit wrong that takes in the text's last line break
// (it drops a line, or all of it). So that line break stays out of the edit:
// what the old and new text end with alike is left as it is, and if the last
// line break still changes, the edit goes in two steps (two for Undo too):
// up to that line break, then what comes after it.
function editSource(start, end, text) {
  const { editor } = active;
  const { value } = editor;
  let same = 0;
  while (same < Math.min(end - start, text.length) && value[end - 1 - same] === text[text.length - 1 - same]) same += 1;
  end -= same;
  text = text.slice(0, text.length - same);
  if (start === end && !text) return;

  const back = document.activeElement;
  editor.focus({ preventScroll: true });
  if (end === value.length && end > start && text && value.endsWith('\n')) {
    const cut = text.lastIndexOf('\n'); // what the last line break becomes
    editor.setSelectionRange(start, end - 1);
    insertText(cut >= 0 ? text.slice(0, cut) : text);
    const at = start + (cut >= 0 ? cut : text.length); // the line break, now the last character
    if (cut < 0) editor.setSelectionRange(at, at + 1); // gone
    else editor.setSelectionRange(at + 1, at + 1); // kept, with text after it
    if (cut < 0 || cut < text.length - 1) insertText(cut < 0 ? '' : text.slice(cut + 1));
  } else {
    editor.setSelectionRange(start, end);
    insertText(text);
  }
  if (back && back !== editor && back !== document.body) back.focus({ preventScroll: true });
}

// The text that replaces a match. With regular expressions, $1, $<name>, $&
// and $$ as in JavaScript's replace, and \n and \t for a new line and a tab.
function replacementFor(match) {
  if (!find.regex) return find.replacement;
  return find.replacement.replace(/\$(\$|&|\d{1,2}|<([^>]*)>)|\\([nt\\])/g, (all, what, name, escaped) => {
    if (escaped) return { n: '\n', t: '\t', '\\': '\\' }[escaped];
    if (what === '$') return '$';
    if (what === '&') return match[0];
    if (name !== undefined) return match.groups ? match.groups[name] ?? '' : all;
    const number = Number(what);
    if (number > 0 && number < match.length) return match[number] ?? '';
    const one = Number(what[0]); // $12 with one group: $1, then "2"
    if (what.length === 2 && one > 0 && one < match.length) return (match[one] ?? '') + what[1];
    return all;
  });
}

// Replacing edits the Markdown: from Preview only, the editor comes back first.
function readyToReplace() {
  if (!find.open || !active) return false;
  if (state.view === 'preview') bringBackEditor();
  if (findStale()) refreshFind();
  return find.mode === 'source' && !find.error && Boolean(find.query);
}

// Replace: the match it is on (the editor's selection), then on to the next.
// Not on one yet: only to the next.
function replaceOne() {
  if (!readyToReplace()) return;
  const { editor } = active;
  const match = find.matches[find.current];
  if (!match || editor.selectionStart !== match.start || editor.selectionEnd !== match.end) {
    stepFind(1);
    return;
  }
  const text = replacementFor(match.match);
  editSource(match.start, match.end, text);
  find.origin = match.start + text.length;
  find.note = '';
  refreshFind({ seek: true });
}

// Replace All: every match, in one step for Undo.
function replaceAll() {
  if (!readyToReplace()) return;
  const { editor } = active;
  const source = editor.value;
  const pattern = findPattern();
  const { found } = pattern ? matchesIn(source, pattern, { limit: Infinity }) : { found: [] };
  if (!found.length) return;
  let text = '';
  let at = found[0].start;
  for (const { start, end, match } of found) {
    text += source.slice(at, start) + replacementFor(match);
    at = end;
  }
  const { scrollTop } = editor;
  editSource(found[0].start, at, text);
  editor.setSelectionRange(found[0].start, found[0].start);
  editor.scrollTop = scrollTop;
  refreshFind();
  find.note = `Replaced ${numberFormat.format(found.length)}`;
  showFindCount();
}

// The options are kept for next time; the search itself isn't.
const FIND_OPTIONS = { matchCase: 'findCase', wholeWord: 'findWord', regex: 'findRegex' };

function saveFindOptions() {
  try {
    localStorage.setItem('findOptions', JSON.stringify({ matchCase: find.matchCase, wholeWord: find.wholeWord, regex: find.regex }));
  } catch {
    /* not remembered */
  }
}

function loadFindOptions() {
  try {
    const saved = JSON.parse(localStorage.getItem('findOptions') ?? '{}');
    for (const name of Object.keys(FIND_OPTIONS)) find[name] = saved?.[name] === true;
  } catch {
    /* defaults */
  }
  for (const [name, button] of Object.entries(FIND_OPTIONS)) els[button].setAttribute('aria-pressed', String(find[name]));
}

for (const [name, button] of Object.entries(FIND_OPTIONS)) {
  els[button].addEventListener('click', () => {
    find[name] = !find[name];
    els[button].setAttribute('aria-pressed', String(find[name]));
    saveFindOptions();
    find.note = '';
    if (find.mode === 'source' && find.current >= 0) find.origin = find.matches[find.current]?.start ?? find.origin;
    refreshFind({ seek: true });
  });
}

// The bar's buttons leave the keyboard focus where it was (in a field).
els.findBar.addEventListener('mousedown', (event) => {
  if (event.target.closest('button')) event.preventDefault();
});

els.findText.addEventListener('input', () => {
  find.query = els.findText.value;
  find.note = '';
  refreshFind({ seek: true });
});
els.findReplacement.addEventListener('input', () => (find.replacement = els.findReplacement.value));

els.findBar.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeFind();
  } else if (event.key === 'Enter' && event.ctrlKey && event.altKey) {
    event.preventDefault();
    replaceAll();
  } else if (event.key === 'Enter' && event.target === els.findReplacement && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    replaceOne();
  } else if (event.key === 'Enter' && event.target === els.findText && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    stepFind(event.shiftKey ? -1 : 1);
  }
});

els.findPrevious.addEventListener('click', () => stepFind(-1));
els.findNext.addEventListener('click', () => stepFind(1));
els.findClose.addEventListener('click', closeFind);
els.findReplaceOne.addEventListener('click', replaceOne);
els.findReplaceAll.addEventListener('click', replaceAll);
els.findExpand.addEventListener('click', () => {
  const shown = els.findReplaceRow.hidden;
  if (shown && state.view === 'preview') bringBackEditor();
  showReplaceRow(shown);
  (shown ? els.findReplacement : els.findText).focus();
});

// The letter a Ctrl shortcut is on: by the key's own letter, or by its place
// on the keyboard when the layout types another script (Cyrillic, Greek…).
function shortcutLetter(event) {
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  return /^Key[A-Z]$/.test(event.code) ? event.code.slice(3).toLowerCase() : key;
}

// Ctrl+F, Ctrl+R, F3 and Shift+F3 from anywhere; Esc from the document too.
window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) return;
  const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
  const letter = ctrl ? shortcutLetter(event) : '';
  if (letter === 'f' || letter === 'r') {
    event.preventDefault();
    openFind({ replace: letter === 'r' });
  } else if (event.key === 'F3' && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault();
    findAgain(event.shiftKey ? -1 : 1);
  } else if (event.key === 'Escape' && find.open && (event.target === active?.editor || els.previewPane.contains(event.target))) {
    event.preventDefault();
    closeFind();
  }
});

// The editor's marks scroll with it, and are laid out again with it.
els.editorPane.addEventListener(
  'scroll',
  (event) => {
    if (findLayer && !findLayer.hidden && event.target === active?.editor) findLayer.scrollTop = active.editor.scrollTop;
  },
  { capture: true, passive: true },
);
new ResizeObserver(() => find.open && paintEditorMatches()).observe(els.editorPane);

// ---------------------------------------------------------------------------
// Tab strip

els.tabs.addEventListener('click', (event) => {
  const doc = tabDoc(event.target);
  if (!doc) return;
  if (event.target.closest('.tab-close')) actions.closeTab(doc);
  else activate(doc);
});

// The × shouldn't take focus away from the editor.
els.tabs.addEventListener('mousedown', (event) => {
  if (event.target.closest('.tab-close') || event.button === 1) event.preventDefault(); // 1: no autoscroll
});

// Middle click closes a tab, as in a browser.
els.tabs.addEventListener('auxclick', (event) => {
  const doc = event.button === 1 && tabDoc(event.target);
  if (doc) actions.closeTab(doc);
});

// Double-click the empty end of the strip for a new document.
els.tabs.addEventListener('dblclick', (event) => {
  if (event.target === els.tabs) actions.new();
});

// When tabs overflow, the mouse wheel scrolls the strip sideways.
els.tabs.addEventListener(
  'wheel',
  (event) => {
    if (!event.deltaY || els.tabs.scrollWidth <= els.tabs.clientWidth) return;
    event.preventDefault();
    tabsHeading = null; // the wheel takes over from the arrows
    els.tabs.scrollLeft += event.deltaY;
  },
  { passive: false },
);

// The arrows either side of the strip, shown when the tabs don't all fit.
// Each click brings the next tab that is hidden or cut off that way fully
// into view; an arrow is dimmed when there's nothing more that way.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let tabsHeading = null; // where a smooth scroll of the strip is going: a quick second click goes on from there

function showTabArrows() {
  const strip = els.tabs;
  const shown = els.toolbar.classList.contains('tabs-overflow');
  // The strip's room without the arrows, so they don't stay only for the room they take.
  const room = strip.clientWidth + (shown ? els.tabsLeft.offsetWidth + els.tabsRight.offsetWidth : 0);
  els.toolbar.classList.toggle('tabs-overflow', strip.scrollWidth > room + 1);
  els.tabsLeft.disabled = strip.scrollLeft <= 1;
  els.tabsRight.disabled = strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 1;
}

// After the layout of a change: showing the arrows resizes the strip, which a
// ResizeObserver may not do in its own callback.
let tabArrowsQueued = false;
function queueTabArrows() {
  if (tabArrowsQueued) return;
  tabArrowsQueued = true;
  requestAnimationFrame(() => {
    tabArrowsQueued = false;
    showTabArrows();
  });
}

function scrollTabs(direction) {
  const strip = els.tabs;
  const from = tabsHeading ?? strip.scrollLeft;
  const width = strip.clientWidth;
  const origin = strip.getBoundingClientRect().left - strip.scrollLeft; // where the strip's content starts on screen
  const spans = [...strip.children].map((tab) => {
    const { left, right } = tab.getBoundingClientRect();
    return { left: left - origin, right: right - origin };
  });
  let to;
  if (direction > 0) {
    const next = spans.find(({ right }) => right > from + width + 1);
    to = next ? next.right - width : Infinity;
  } else {
    const next = spans.findLast(({ left }) => left < from - 1);
    to = next ? next.left : 0;
  }
  to = Math.max(0, Math.min(to, strip.scrollWidth - width));
  if (Math.abs(to - from) < 1) return;
  tabsHeading = to;
  strip.scrollTo({ left: to, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
}

for (const [button, direction] of [
  [els.tabsLeft, -1],
  [els.tabsRight, 1],
]) {
  button.addEventListener('mousedown', (event) => event.preventDefault()); // the editor keeps the focus
  button.addEventListener('click', () => scrollTabs(direction));
}
els.tabs.addEventListener('scroll', showTabArrows, { passive: true });
els.tabs.addEventListener('scrollend', () => (tabsHeading = null));
// A tab opened, closed or renamed, a window of another width, the tab font arriving.
new MutationObserver(queueTabArrows).observe(els.tabs, { childList: true, subtree: true, characterData: true });
new ResizeObserver(queueTabArrows).observe(els.tabs);
document.fonts?.addEventListener('loadingdone', queueTabArrows);

// Keyboard on the strip: arrows/Home/End move between tabs, Delete closes one.
els.tabs.addEventListener('keydown', (event) => {
  const doc = tabDoc(event.target);
  if (!doc) return;
  const index = docs.indexOf(doc);
  const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: docs.length - 1 }[event.key];
  if (next !== undefined) {
    event.preventDefault();
    activate(docs[(next + docs.length) % docs.length], { focus: 'tab' });
  } else if (event.key === 'Delete') {
    event.preventDefault();
    actions.closeTab(doc);
  }
});

// Ctrl+Tab / Ctrl+Shift+Tab (and Ctrl+PageDown / PageUp) switch tabs from anywhere.
window.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.altKey || event.metaKey) return;
  let step = 0;
  if (event.key === 'Tab') step = event.shiftKey ? -1 : 1;
  else if (event.key === 'PageDown' && !event.shiftKey) step = 1;
  else if (event.key === 'PageUp' && !event.shiftKey) step = -1;
  if (!step) return;
  event.preventDefault();
  cycleTab(step);
});

// ---------------------------------------------------------------------------
// Layout

// Narrower than this (a phone held upright) there's no room for two panes:
// Split shows the preview, and the split comes back when there is room again.
const roomForSplit = matchMedia('(min-width: 600px)');
let chosenView = 'split';

function setView(view, { remember = true, focus = true } = {}) {
  if (!VIEW_MODES.includes(view)) view = 'split';
  chosenView = view;
  if (view === 'split' && !roomForSplit.matches) view = 'preview';
  state.view = view;
  els.workspace.dataset.view = view;
  for (const button of els.viewButtons) {
    button.setAttribute('aria-checked', String(button.dataset.view === view));
  }
  api.setViewMode(view);
  if (remember) {
    try {
      localStorage.setItem('view', chosenView);
    } catch {
      /* storage unavailable: not worth failing over */
    }
  }
  if (focus) focusActive();
  syncScroll();
  // Find: into Preview only it looks through what the preview shows, from the
  // top in sight; out of it, through the Markdown, from the caret.
  if (find.open && active) {
    const mode = view === 'preview' ? 'preview' : 'source';
    if (mode !== find.mode) {
      find.origin = mode === 'preview' ? els.previewPane.scrollTop : active.editor.selectionStart;
      refreshFind({ seek: true, reveal: false });
    } else {
      refreshFind();
    }
  }
}

roomForSplit.addEventListener('change', () => setView(chosenView, { remember: false, focus: false }));

for (const button of els.viewButtons) {
  button.addEventListener('click', () => setView(button.dataset.view));
}

// ---------------------------------------------------------------------------
// Resizable split

const MIN_PANE_WIDTH = 240; // px; styles.css enforces the same with clamp()
let split = 0.5; // editor's share of the width

function setSplit(ratio, { remember = true } = {}) {
  const width = els.workspace.clientWidth;
  const min = width ? Math.min(0.5, MIN_PANE_WIDTH / width) : 0.1;
  split = Math.min(1 - min, Math.max(min, ratio));
  els.workspace.style.setProperty('--split', `${(split * 100).toFixed(2)}%`);
  els.splitter.setAttribute('aria-valuenow', String(Math.round(split * 100)));
  if (remember) {
    try {
      localStorage.setItem('split', String(split));
    } catch {
      /* storage unavailable: the size just won't be remembered */
    }
  }
}

els.splitter.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  els.splitter.setPointerCapture(event.pointerId);
  document.body.classList.add('resizing');

  const area = els.workspace.getBoundingClientRect();
  const handle = els.splitter.getBoundingClientRect();
  // Keep the line where it was grabbed instead of jumping to the pointer.
  const grabOffset = event.clientX - (handle.left + handle.width / 2);
  let ratio = split;
  let frame = 0;

  const move = (e) => {
    ratio = (e.clientX - grabOffset - area.left) / area.width;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => setSplit(ratio, { remember: false }));
  };
  const end = () => {
    cancelAnimationFrame(frame);
    els.splitter.removeEventListener('pointermove', move);
    els.splitter.removeEventListener('pointerup', end);
    els.splitter.removeEventListener('pointercancel', end);
    document.body.classList.remove('resizing');
    setSplit(ratio);
    syncScroll();
  };
  els.splitter.addEventListener('pointermove', move);
  els.splitter.addEventListener('pointerup', end);
  els.splitter.addEventListener('pointercancel', end);
});

els.splitter.addEventListener('dblclick', () => {
  setSplit(0.5);
  syncScroll();
});

els.splitter.addEventListener('keydown', (event) => {
  const step = event.shiftKey ? 0.1 : 0.02;
  const next = { ArrowLeft: split - step, ArrowRight: split + step, Home: 0, End: 1, Enter: 0.5 }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  setSplit(next);
  syncScroll();
});

// ---------------------------------------------------------------------------
// Scrolling together, and double-clicks in the preview (see syncScroll)

for (const [pane, name] of [
  [els.editorPane, 'editor'],
  [els.previewPane, 'preview'],
]) {
  for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
    pane.addEventListener(type, () => (scrollLead = name), { capture: true, passive: true });
  }
}

els.previewPane.addEventListener('scroll', () => scrollLead === 'preview' && syncScroll('preview'), { passive: true });

// A new width, an image or a font arriving: the panes line up again.
new ResizeObserver(() => syncScroll()).observe(els.preview);
for (const pane of [els.editorPane, els.previewPane]) new ResizeObserver(() => syncScroll()).observe(pane);
document.fonts?.addEventListener('loadingdone', () => syncScroll());

// A narrower window, a shorter tab strip: the active tab stays in view on it.
new ResizeObserver(() => active?.tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })).observe(els.tabs);

// Puts the editor's caret at an offset of its text, with its line level with
// y (a height in the window), and the focus in the editor.
function editAt(offset, y) {
  const { editor } = active;
  window.getSelection().removeAllRanges(); // a word selected in the preview
  editor.setSelectionRange(offset, offset);
  editor.focus({ preventScroll: true });
  const [top] = editorTops(editor, [offset]);
  const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 24;
  editor.scrollTop = top + lineHeight / 2 - (y - (editor.getBoundingClientRect().top + editor.clientTop));
}

// The caret goes to an offset of the Markdown, its line level with y. In
// Split the preview stays put: it still leads (the click was in it), until the
// editor is scrolled or typed in. From Preview only, the editor comes back
// beside the preview (on its own in a window too narrow for both), and the
// preview follows it there.
function editFromPreview(offset, y) {
  const reveal = state.view === 'preview';
  if (reveal) setView(roomForSplit.matches ? 'split' : 'editor', { focus: false });
  editAt(offset, y);
  if (reveal) {
    scrollLead = 'editor';
    syncScroll();
  }
}

// A double-click in the preview (Split or Preview only) edits the place clicked.
els.preview.addEventListener('dblclick', (event) => {
  if (state.view === 'editor' || !active) return;
  renderIfStale(); // keystrokes not shown yet
  const offset = sourceOffsetAt(event.clientX, event.clientY);
  if (offset !== null) editFromPreview(offset, event.clientY);
});

// ---------------------------------------------------------------------------
// The right-click menu (also the Menu key and Shift+F10)
//
// In the editor: Undo, Cut, Copy, Paste and the like, and Read from Here, from
// the caret (a right click puts it where it clicks). In the preview: Edit
// Here, which puts the editor's caret on the Markdown of the place clicked
// (as a double-click does), Read from Here, a link's Open and Copy,
// and Copy and Select All. The settings' text fields get the editing ones.
// The main process shows it, a native menu like Export's, and sends the
// commands back by name. Android has no showContextMenu: its own long-press
// menu stays.

// Where the menu was opened, for its commands: { doc, source (the text then),
// y, editAt (an offset of the text, or null), readFrom (readingFrom), link }.
let menuPlace = null;

// That place, if the document is still as it was.
function placeOfMenu() {
  const place = menuPlace;
  return place?.doc === active && place.source === active.editor.value ? place : null;
}

// What the main process is sent: item ids in order ('-' between groups) and
// which of them are greyed out. An entry is an id, [id, enabled], or nothing.
function menuOf(entries) {
  const items = [];
  const disabled = [];
  for (const entry of entries) {
    if (!entry) continue;
    const [id, enabled = true] = Array.isArray(entry) ? entry : [entry];
    items.push(id);
    if (!enabled) disabled.push(id);
  }
  return { items, disabled };
}

// Summarize what is selected, or else the document (desktop only).
const summaryItem = () => canSummarize && (currentSelection() ? 'context:summarize-selection' : 'context:summarize-document');

const readingItems = (readFrom) => [
  ['context:read-from-here', Boolean(readFrom)],
  currentSelection() && 'context:read-selection',
  reading && (reading.paused ? 'reading:resume' : 'reading:pause'),
  reading && 'reading:stop',
  'read-settings',
];

function editorMenu() {
  const { editor } = active;
  const selected = editor.selectionStart !== editor.selectionEnd;
  lastArea = 'editor';
  renderIfStale(); // reading goes by the preview
  menuPlace = { doc: active, source: editor.value, readFrom: readingFrom(previewPointAt(editor.selectionStart)) };
  return menuOf([
    'undo',
    'redo',
    '-',
    ['cut', selected],
    ['copy', selected],
    'paste',
    'select-all',
    '-',
    ...readingItems(menuPlace.readFrom),
    '-',
    summaryItem(),
  ]);
}

function previewMenu(event) {
  const { clientX: x, clientY: y } = event;
  const link = els.preview.contains(event.target) ? event.target.closest('a[href]') : null;
  lastArea = 'preview';
  renderIfStale();
  menuPlace = {
    doc: active,
    source: active.editor.value,
    y,
    editAt: sourceOffsetAt(x, y),
    readFrom: readingFrom(caretPointAt(x, y)),
    link,
  };
  const menu = menuOf([
    ['context:edit-here', menuPlace.editAt !== null],
    '-',
    ...readingItems(menuPlace.readFrom),
    '-',
    summaryItem(),
    '-',
    link && 'context:open-link',
    link && 'copy-link',
    '-',
    ['copy', Boolean(currentSelection())],
    'context:select-preview',
  ]);
  if (link) menu.link = linkAddress(link);
  return menu;
}

// In the summary panel: reading it (from the word clicked, or the part
// selected), and Copy and Select All of its text.
function summaryMenu(event) {
  lastArea = 'summary';
  const ready = Boolean(summaryShown?.markdown);
  const readFrom = ready ? readingFrom(caretPointAt(event.clientX, event.clientY), els.summaryText) : null;
  const selected = Boolean(summarySelectionBlocks());
  menuPlace = { summary: summaryShown, readFrom };
  return menuOf([
    ['context:read-from-here', Boolean(readFrom)],
    ready && selected && 'context:read-selection',
    reading && (reading.paused ? 'reading:resume' : 'reading:pause'),
    reading && 'reading:stop',
    'read-settings',
    '-',
    ['copy', selected],
    ['context:select-summary', ready],
  ]);
}

// On a tab: closing it, the others, those on one side of it, the saved ones,
// or all of them. What wouldn't close anything is greyed out.
function tabMenu(doc) {
  const index = docs.indexOf(doc);
  menuPlace = { tab: doc };
  return menuOf([
    'tab:close',
    ['tab:close-others', docs.length > 1],
    ['tab:close-left', index > 0],
    ['tab:close-right', index < docs.length - 1],
    '-',
    ['tab:close-saved', docs.some((d) => !d.dirty)],
    'tab:close-all',
  ]);
}

// The tab the menu was opened on, if it's still open.
const menuTab = () => (menuPlace?.tab && docs.includes(menuPlace.tab) ? menuPlace.tab : null);

function closeAround(which) {
  const doc = menuTab();
  if (!doc) return;
  const index = docs.indexOf(doc);
  const list = { others: docs.filter((d) => d !== doc), left: docs.slice(0, index), right: docs.slice(index + 1) }[which];
  actions.closeTabs(list, doc);
}

// A text field of the settings. A key's text isn't copied out of it.
function fieldMenu(field) {
  const copyable = field.selectionStart !== field.selectionEnd && field.type !== 'password';
  return menuOf(['undo', 'redo', '-', ['cut', copyable], ['copy', copyable], 'paste', 'select-all']);
}

document.addEventListener('contextmenu', (event) => {
  if (!api.showContextMenu) return;
  event.preventDefault();
  const { target } = event;
  menuPlace = null;
  let menu = null;
  if (active && target === active.editor) menu = editorMenu();
  else if (tabDoc(target)) menu = tabMenu(tabDoc(target));
  else if (active && els.previewPane.contains(target)) menu = previewMenu(event);
  else if (els.summaryBody.contains(target)) menu = summaryMenu(event);
  else if (target.matches?.('input, textarea') && typeof target.selectionStart === 'number') menu = fieldMenu(target);
  if (menu) api.showContextMenu(Math.round(event.clientX), Math.round(event.clientY), menu);
});

// Edit Here: as a double-click on that place would.
function editHere() {
  const place = placeOfMenu();
  if (place?.editAt != null) editFromPreview(place.editAt, place.y);
}

function readFromHere() {
  if (menuPlace?.summary) {
    if (menuPlace.summary === summaryShown && menuPlace.readFrom) readSummary(menuPlace.readFrom);
    return;
  }
  const place = placeOfMenu();
  if (place?.readFrom) startReading(place.readFrom);
}

// ---------------------------------------------------------------------------
// Preview links

function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function scrollToAnchor(id) {
  const target =
    els.preview.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`) ??
    [...els.preview.querySelectorAll('h1, h2, h3, h4, h5, h6')].find(
      (heading) => slugify(heading.textContent) === id.toLowerCase(),
    );
  target?.scrollIntoView({ block: 'start' });
}

els.preview.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link) return;
  event.preventDefault();
  followLink(link);
});

// Where a link of the preview goes, in full ('#…' as it is).
function linkAddress(link) {
  const href = link.getAttribute('href');
  if (href.startsWith('#')) return href;
  try {
    return new URL(href, active.baseUrl ?? undefined).href;
  } catch {
    return href;
  }
}

// Web links open in the browser, Markdown files in a tab, '#…' further down.
function followLink(link) {
  const href = link.getAttribute('href');
  if (href.startsWith('#')) {
    scrollToAnchor(decodeURIComponent(href.slice(1)));
    return;
  }

  let url;
  try {
    url = new URL(href, active.baseUrl ?? undefined);
  } catch {
    return; // relative link in an unsaved document: nothing to resolve against
  }

  if (['http:', 'https:', 'mailto:'].includes(url.protocol)) {
    api.openExternal(url.href);
  } else if (url.protocol === 'file:' && MARKDOWN_PATH.test(url.pathname)) {
    url.hash = '';
    actions.openPaths([url.href]); // in its own tab
  }
}

// ---------------------------------------------------------------------------
// Drag and drop files onto the window

const carriesFiles = (event) => event.dataTransfer?.types.includes('Files');
let dragDepth = 0;

window.addEventListener('dragenter', (event) => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  dragDepth += 1;
  document.body.classList.add('drag-over');
});

window.addEventListener('dragover', (event) => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});

window.addEventListener('dragleave', (event) => {
  if (!carriesFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.body.classList.remove('drag-over');
});

window.addEventListener('drop', (event) => {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('drag-over');
  const paths = [...event.dataTransfer.files].map((file) => api.pathForFile(file)).filter(Boolean);
  if (paths.length) actions.openPaths(paths);
});

// ---------------------------------------------------------------------------
// Wiring

// ---------------------------------------------------------------------------
// Zoom: the document only (the editor's text and the preview, through --zoom
// in styles.css); the toolbar, tabs and status bar keep their size. In the
// browser's steps, kept for the next start.

const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
let zoom = 1;

// The panes on screen keep the same line (the editor) and block (the preview)
// at the top, as far into it as it was. (The tabs in the background keep the
// same share of the way down: activate.)
function zoomDocument(next) {
  const editor = active?.editor.offsetParent ? active.editor : null;
  const pane = els.previewPane.offsetParent ? els.previewPane : null;
  const editorAt = editor && editorPlace(editor);
  const previewAt = pane && previewPlace(pane);
  const previewShare = pane && pane.scrollTop / (pane.scrollHeight || 1);
  document.documentElement.style.setProperty('--zoom', String(next));
  if (editorAt) restoreEditorPlace(editor, editorAt);
  if (pane && !restorePreviewPlace(pane, previewAt)) pane.scrollTop = previewShare * pane.scrollHeight;
  if (state.view === 'split') syncScroll();
}

// The editor's line at its top, and how far into it (wrapped lines are tall).
function editorPlace(editor) {
  const text = editor.value;
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const tops = editorTops(editor, starts);
  let line = 0;
  while (line + 1 < tops.length && tops[line + 1] <= editor.scrollTop) line++;
  const height = (tops[line + 1] ?? editor.scrollHeight) - tops[line];
  return { starts, line, into: height > 0 ? (editor.scrollTop - tops[line]) / height : 0 };
}

function restoreEditorPlace(editor, { starts, line, into }) {
  const tops = editorTops(editor, starts);
  const height = (tops[line + 1] ?? editor.scrollHeight) - tops[line];
  editor.scrollTop = tops[line] + into * height;
}

// The preview's block at its top (the innermost), or else the next one down,
// and how far into it (or above it) the top is, in its own heights.
function previewPlace(pane) {
  const top = pane.getBoundingClientRect().top + pane.clientTop;
  let place = null;
  for (const el of els.preview.querySelectorAll('[data-source]')) {
    const box = el.getBoundingClientRect();
    if (!box.height || box.bottom <= top) continue;
    const holds = box.top <= top;
    const better = !place || (holds ? !place.holds || box.height < place.height : !place.holds && box.top < place.top);
    if (better) place = { el, holds, top: box.top, height: box.height, into: (top - box.top) / box.height };
  }
  return place;
}

function restorePreviewPlace(pane, place) {
  if (!place?.el.isConnected) return false;
  const box = place.el.getBoundingClientRect();
  pane.scrollTop += box.top + place.into * box.height - (pane.getBoundingClientRect().top + pane.clientTop);
  return true;
}

function setZoom(factor, { remember = true } = {}) {
  zoom = ZOOM_STEPS.includes(factor) ? factor : 1;
  zoomDocument(zoom);
  if (find.open) paintEditorMatches(); // the editor's text, in its new size
  const percent = `${Math.round(zoom * 100)}%`;
  els.zoomLevel.textContent = percent;
  els.zoomLevel.setAttribute('aria-label', `Zoom ${percent}. Back to 100%`);
  els.zoomOut.disabled = zoom === ZOOM_STEPS[0];
  els.zoomIn.disabled = zoom === ZOOM_STEPS.at(-1);
  if (remember) {
    try {
      localStorage.setItem('zoom', String(zoom));
    } catch {
      /* not remembered */
    }
  }
}

function stepZoom(step) {
  const index = ZOOM_STEPS.indexOf(zoom) + step;
  if (index >= 0 && index < ZOOM_STEPS.length) setZoom(ZOOM_STEPS[index]);
}

// Clicks leave the keyboard focus where it was.
els.zoomOut.parentElement.addEventListener('mousedown', (event) => event.preventDefault());
els.zoomOut.addEventListener('click', () => stepZoom(-1));
els.zoomIn.addEventListener('click', () => stepZoom(1));
els.zoomLevel.addEventListener('click', () => setZoom(1));

// Ctrl+Plus (or =), Ctrl+Minus, Ctrl+0, the keypad's too, from anywhere.
window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const { key, code } = event;
  let action = null;
  if (key === '+' || key === '=' || code === 'NumpadAdd') action = () => stepZoom(1);
  else if (key === '-' || key === '_' || code === 'NumpadSubtract') action = () => stepZoom(-1);
  else if ((key === '0' || code === 'Numpad0') && !event.shiftKey) action = () => setZoom(1);
  if (!action) return;
  event.preventDefault();
  action();
});

// Ctrl+wheel: a notch a step, a touchpad's small moves added up. The listener
// is there only while Ctrl is down, so ordinary scrolling never waits for it.
// (Over the window without the focus, the main process gets it: zoom-changed.)
let wheelZoom = 0;
let wheelZoomTimer = 0;
function zoomByWheel(event) {
  if (!event.ctrlKey) return;
  event.preventDefault();
  wheelZoom += event.deltaY;
  clearTimeout(wheelZoomTimer);
  wheelZoomTimer = setTimeout(() => (wheelZoom = 0), 400);
  if (Math.abs(wheelZoom) < 50) return;
  stepZoom(wheelZoom < 0 ? 1 : -1);
  wheelZoom = 0;
}
function listenForWheelZoom(on) {
  if (on) window.addEventListener('wheel', zoomByWheel, { passive: false });
  else window.removeEventListener('wheel', zoomByWheel);
}
window.addEventListener('keydown', (event) => event.key === 'Control' && listenForWheelZoom(true));
window.addEventListener('keyup', (event) => event.key === 'Control' && listenForWheelZoom(false));
window.addEventListener('blur', () => listenForWheelZoom(false));

// ---------------------------------------------------------------------------
// Theme: light or dark. The api keeps the choice and applies it: on the
// desktop the main process turns the whole app (the page sees it as
// prefers-color-scheme; View › Theme there too), on Android mobile-api.js sets
// data-theme on <html>. styles.css follows either.

const systemDark = matchMedia('(prefers-color-scheme: dark)');

function isDark() {
  const chosen = document.documentElement.dataset.theme;
  return chosen ? chosen === 'dark' : systemDark.matches;
}

// The button offers the other one: a moon while light, a sun while dark.
function showTheme() {
  const dark = isDark();
  const label = dark ? 'Light theme' : 'Dark theme';
  els.themeButton.classList.toggle('is-dark', dark);
  els.themeButton.title = label;
  els.themeButton.setAttribute('aria-label', label);
}

// Light to dark and back. Back to what the system shows is "as the system"
// again, so it follows the system's own changes from then on.
async function toggleTheme() {
  await api.toggleTheme();
  showTheme();
}

systemDark.addEventListener('change', showTheme);
els.themeButton.addEventListener('mousedown', (event) => event.preventDefault());
els.themeButton.addEventListener('click', toggleTheme);
showTheme();

// ---------------------------------------------------------------------------
// Files changed or removed by other programs (the main process watches them)

api.onDiskChange((change) => {
  const doc = docs.find((d) => d.id === change?.id);
  if (!doc) return;
  const waiting = doc.diskChange; // a question is already queued: it takes this one
  doc.diskChange = change;
  if (!waiting) actions.diskChange(doc);
});

api.onDiskPresence((id, present) => {
  const doc = docs.find((d) => d.id === id);
  if (!doc) return;
  doc.missing = !present;
  updateDirty(doc);
  if (doc !== active) return;
  showDocDetails();
  if (!present) showStatus(`${doc.name} was deleted or moved by another program. Save it to keep it.`);
  else clearStatus();
});

// The export choices are a native menu, opened just under the button.
els.exportButton.addEventListener('click', () => {
  const rect = els.exportButton.getBoundingClientRect();
  api.showExportMenu(Math.round(rect.left), Math.round(rect.bottom + 4));
});

// Commands from the menu bar (by name) and the toolbar icons (data-action).
const commands = {
  'export:pdf': () => actions.export('pdf'),
  'export:docx': () => actions.export('docx'),
  'export:html': () => actions.export('html'),
  new: () => actions.new(),
  open: () => actions.open(),
  save: () => actions.save(),
  'save-as': () => actions.saveAs(),
  print: () => actions.print(),
  'read-aloud': () => (reading ? stopReading() : startReading()),
  'read-settings': showReadSettings,
  summarize: toggleSummary,
  'summary-settings': () => showSummarySettings(),
  'summary-instructions': editSummaryInstructions,
  'reading:pause': () => reading && !reading.paused && togglePause(),
  'reading:resume': () => reading?.paused && togglePause(),
  'reading:stop': stopReading,
  // The right-click menu's own.
  'context:edit-here': editHere,
  'context:read-from-here': readFromHere,
  'context:read-selection': () => startReading(),
  'context:summarize-selection': () => summarize(summarySource()),
  'context:summarize-document': () => summarize(summarySource({ whole: true })),
  'context:open-link': () => menuPlace?.link && followLink(menuPlace.link),
  'context:select-preview': () => window.getSelection().selectAllChildren(els.preview),
  'context:select-summary': () => window.getSelection().selectAllChildren(els.summaryText),
  find: () => openFind(),
  replace: () => openFind({ replace: true }),
  'find:next': () => findAgain(1),
  'find:previous': () => findAgain(-1),
  'close-tab': () => active && actions.closeTab(active),
  'close-all': () => actions.closeAll(),
  // The tab menu's.
  'tab:close': () => menuTab() && actions.closeTab(menuTab()),
  'tab:close-others': () => closeAround('others'),
  'tab:close-left': () => closeAround('left'),
  'tab:close-right': () => closeAround('right'),
  'tab:close-saved': () => actions.closeTabs(docs.filter((d) => !d.dirty), menuTab()),
  'tab:close-all': () => actions.closeAll(),
  'tab:next': () => cycleTab(1),
  'tab:previous': () => cycleTab(-1),
  'format:bold': () => toggleWrap('**', 'bold text'),
  'format:italic': () => toggleWrap('_', 'italic text'),
  'format:code': () => toggleWrap('`', 'code'),
  'format:link': insertLink,
  'view:editor': () => setView('editor'),
  'view:split': () => setView('split'),
  'view:preview': () => setView('preview'),
  'zoom:in': () => stepZoom(1),
  'zoom:out': () => stepZoom(-1),
  'zoom:reset': () => setZoom(1),
  'theme:toggle': toggleTheme,
};

// Clicking an icon leaves the keyboard focus in the editor.
els.fileActions.addEventListener('mousedown', (event) => {
  if (event.target.closest('.icon-button')) event.preventDefault();
});
els.fileActions.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (button) commands[button.dataset.action]?.();
});

// Pause and Stop in the status bar, also without taking the focus.
els.statusReading.addEventListener('mousedown', (event) => event.preventDefault());
els.readingPause.addEventListener('click', togglePause);
els.readingStop.addEventListener('click', stopReading);
els.readingSpeed.addEventListener('change', () => setReadingSpeed(Number(els.readingSpeed.value)));

document.addEventListener('focusin', (event) => {
  if (event.target === active?.editor) lastArea = 'editor';
  else if (els.previewPane.contains(event.target)) lastArea = 'preview';
  else return;
  updateReadTitle();
});

// Selecting text (in the editor or the preview) changes what the button reads.
let titleFrame = 0;
document.addEventListener('selectionchange', () => {
  cancelAnimationFrame(titleFrame);
  titleFrame = requestAnimationFrame(updateReadTitle);
});

api.onMenu((action) => commands[action]?.());
api.onOpenPaths((paths) => actions.openPaths(paths));
// One question at a time, however often the window is asked to close.
let closing = false;
api.onRequestClose(async () => {
  if (closing) return;
  closing = true;
  try {
    await actions.closeWindow();
  } finally {
    closing = false;
  }
});

async function start() {
  let savedView = 'split';
  let savedSplit = NaN;
  let savedSpeed = 1;
  let savedZoom = 1;
  let savedSummaryWidth = NaN;
  try {
    savedZoom = parseFloat(localStorage.getItem('zoom') ?? '1');
    savedView = localStorage.getItem('view') ?? 'split';
    savedSplit = parseFloat(localStorage.getItem('split'));
    savedSpeed = parseFloat(localStorage.getItem('readingSpeed') ?? '1');
    savedSummaryWidth = parseFloat(localStorage.getItem('summaryWidth'));
    els.summaryInstructions.open = localStorage.getItem('summaryInstructionsOpen') === 'true';
  } catch {
    /* defaults */
  }
  setView(savedView, { remember: false });
  setSplit(savedSplit > 0 && savedSplit < 1 ? savedSplit : 0.5, { remember: false });
  setReadingSpeed(savedSpeed, { remember: false });
  setZoom(savedZoom, { remember: false });
  setSummaryWidth(savedSummaryWidth > 0 ? savedSummaryWidth : null, { remember: false });
  loadReadAloudSettings();
  loadSummarySettings();
  loadFindOptions();
  updateSummaryControls();
  api.updateNotice?.().then(showUpdate);

  // The main process starts a fresh tab list (also after a reload) and hands
  // over files given on the command line. On the desktop the files open last
  // time come back first, the one on screen then on screen again; they and
  // the command line's replace the blank first tab.
  const waiting = await api.ready();
  const missing = (await exclusive(openFirstTabs, { queue: true })()) ?? []; // a file sent from Explorer meanwhile waits for it
  if (waiting?.length) await actions.openPaths(waiting);
  // Said last: switching tabs clears the status bar.
  if (missing.length === 1) {
    showStatus(`Couldn't open ${missing[0]} again: it was moved or deleted, or its drive isn't there. It's in File › Recently Closed.`);
  } else if (missing.length > 1) {
    showStatus(`Couldn't open ${missing.length} files again: they were moved or deleted, or their drive isn't there. They're in File › Recently Closed.`);
  }
}

// A newer version of MD++, in the status bar (on the desktop; Android has no
// updateNotice).
const updateBar = document.getElementById('status-update');
let updateVersion = null;
function showUpdate(version) {
  updateVersion = version ?? null;
  updateBar.hidden = !version;
  document.getElementById('update-text').textContent = version ? `MD++ ${version} is available` : '';
}
api.onUpdate?.(showUpdate);
document.getElementById('update-get').addEventListener('click', () => {
  api.getUpdate();
  showUpdate(null); // until the next start
});
document.getElementById('update-skip').addEventListener('click', () => {
  api.skipUpdate(updateVersion);
  showUpdate(null);
});

// The first tabs: on the desktop, the files open last time, the one on screen
// then on screen again; else a blank one. Returns the names of those that
// couldn't be opened again.
async function openFirstTabs() {
  const session = await api.restoreSession?.();
  await newDocument();
  if (session?.opened?.length) {
    showOpened(session.opened);
    const doc = docs.find((d) => d.id === session.active);
    if (doc) activate(doc);
  }
  return session?.missing ?? [];
}

start();
