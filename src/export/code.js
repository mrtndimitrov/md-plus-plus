'use strict';

// Syntax highlighting for the Word export. It uses the same highlight.js build
// and extra grammars as the preview (src/renderer/index.html), so both agree on
// which code blocks get highlighted; the colours mirror syntax.css.
// The browser build also works as a CommonJS module.
const hljs = require('@highlightjs/cdn-assets/highlight.min.js');
const { decodeEntities } = require('./text');

const EXTRA_LANGUAGES = ['powershell', 'dos', 'dockerfile'];
const MAX_HIGHLIGHT_CHARS = 200_000;

const INK = {
  keyword: 'A3322A',
  string: '2B6E3F',
  literal: '2F5FD0',
  type: '6C3FA3',
  attr: '875510',
  muted: '5D6470',
  ink: '1C2230',
};

const scopes = (names, style) => names.map((name) => [name, style]);

// highlight.js scope -> Word run formatting. Keep in step with syntax.css.
const SCOPE_STYLES = Object.fromEntries([
  ...scopes(['comment', 'quote'], { color: INK.muted, italics: true }),
  ...scopes(['meta'], { color: INK.muted }),
  ...scopes(['keyword', 'selector-tag', 'name', 'doctag', 'bullet', 'variable.language_', 'deletion'], {
    color: INK.keyword,
  }),
  ...scopes(['string', 'regexp', 'code', 'addition'], { color: INK.string }),
  ...scopes(['number', 'literal', 'symbol', 'link'], { color: INK.literal }),
  ...scopes(['type', 'built_in'], { color: INK.type }),
  ...scopes(
    [
      'attr',
      'attribute',
      'variable',
      'template-variable',
      'selector-class',
      'selector-id',
      'selector-attr',
      'selector-pseudo',
    ],
    { color: INK.attr },
  ),
  ...scopes(['title', 'section'], { color: INK.ink, bold: true }),
  ...scopes(['subst'], { color: INK.ink }),
  ...scopes(['strong'], { bold: true }),
  ...scopes(['emphasis'], { italics: true }),
]);

/** "hljs-title function_" -> the style for "title.function_", else for "title". */
function styleFor(classes) {
  const parts = classes.split(/\s+/).map((c) => c.replace(/^hljs-/, ''));
  return SCOPE_STYLES[parts.join('.')] ?? SCOPE_STYLES[parts[0]] ?? {};
}

let languagesLoaded = null;

/** Registers the extra grammars once. They ship as ES modules, hence async. */
function loadLanguages() {
  languagesLoaded ??= Promise.all(
    EXTRA_LANGUAGES.map(async (name) => {
      const { default: grammar } = await import(`@highlightjs/cdn-assets/es/languages/${name}.min.js`);
      hljs.registerLanguage(name, grammar);
    }),
  );
  return languagesLoaded;
}

/**
 * Splits a code block into formatted pieces, [{ text, color?, bold?, italics? }],
 * or returns null when the info string (```js) names no language highlight.js
 * knows. Call loadLanguages() first.
 */
function highlightRuns(code, info) {
  const language = info?.match(/^\S*/)[0];
  if (!language || !hljs.getLanguage(language) || code.length > MAX_HIGHLIGHT_CHARS) return null;

  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value;
  const runs = [];
  const styles = [{}]; // nested scopes inherit and override their parent's style
  for (const [, classes, close, text] of html.matchAll(/<span class="([^"]*)">|(<\/span>)|([^<]+)/g)) {
    if (classes !== undefined) styles.push({ ...styles.at(-1), ...styleFor(classes) });
    else if (close) styles.length > 1 && styles.pop();
    else runs.push({ ...styles.at(-1), text: decodeEntities(text) });
  }
  return runs;
}

module.exports = { highlightRuns, loadLanguages };
