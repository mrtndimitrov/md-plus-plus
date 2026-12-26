'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadImage, resolveImageUrl } = require('./images');

// The look of the exported page (in the style of md2pdf), and the code colours
// it shares with the preview. Text fonts are the system's (Segoe UI, Consolas);
// only formulas bring fonts, KaTeX's, embedded when the page has any.
const EXPORT_CSS = path.join(__dirname, 'export.css');
const SYNTAX_CSS = path.join(__dirname, '..', 'renderer', 'syntax.css');
const KATEX_DIR = path.dirname(require.resolve('katex/dist/katex.min.css'));

// KaTeX's own fonts, as faces: "KaTeX_Main|400|normal".
const WEIGHT_BOLD = /font-weight:\s*(?:bold|[6-9]00)/;
const faceKey = (family, rule) => `${family}|${WEIGHT_BOLD.test(rule) ? 700 : 400}|${/font-style:\s*italic/.test(rule) ? 'italic' : 'normal'}`;

/**
 * The faces a page's formulas need, judged from KaTeX's rules for the classes
 * in it (.mathnormal → KaTeX_Math italic, .mathbb → KaTeX_AMS, ...). Rules
 * that only make text bold or italic apply to KaTeX_Main.
 */
function neededFaces(css, classes) {
  const faces = new Set(['KaTeX_Main|400|normal']);
  for (const [, selectors, rule] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (selectors.includes('@')) continue; // @font-face
    const family = rule.match(/font-family:\s*(KaTeX_\w+)/)?.[1] ?? (/font-(?:weight|style):/.test(rule) ? 'KaTeX_Main' : null);
    if (!family) continue;
    const applies = selectors.split(',').some((selector) =>
      [...selector.matchAll(/\.([\w-]+)/g)].every(([, name]) => name === 'katex' || classes.has(name)),
    );
    if (applies) faces.add(faceKey(family, rule));
  }
  return faces;
}

/**
 * KaTeX's stylesheet with the fonts the page's formulas use, embedded as
 * data: URIs so the page stands on its own (about 40 KB for plain algebra).
 * Empty when there are no formulas.
 */
async function mathCss(html) {
  if (!html.includes('class="katex')) return '';
  const css = await fs.readFile(path.join(KATEX_DIR, 'katex.min.css'), 'utf8');
  const classes = new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap(([, names]) => names.split(/\s+/)));
  const faces = neededFaces(css, classes);

  const fontFaces = [];
  const rules = css.replace(/@font-face\{[^}]*\}/g, (face) => {
    fontFaces.push(face);
    return '';
  });
  const embedded = await Promise.all(
    fontFaces.map(async (face) => {
      const family = face.match(/font-family:\s*(KaTeX_\w+)/)?.[1];
      const file = face.match(/url\((fonts\/[^)]+\.woff2)\)/)?.[1];
      if (!family || !file || !faces.has(faceKey(family, face))) return '';
      const data = await fs.readFile(path.join(KATEX_DIR, file));
      return face.replace(/src:[^;}]*/, `src:url(data:font/woff2;base64,${data.toString('base64')}) format("woff2")`);
    }),
  );
  return embedded.join('\n') + rules;
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function decodeAttribute(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Replaces local image paths with data: URIs so the page stands on its own. Web images stay links. */
async function embedLocalImages(html, baseDir) {
  const pattern = /(<img\b[^>]*?\ssrc=")([^"]*)(")/gi;
  const replacements = new Map();
  const sources = new Set([...html.matchAll(pattern)].map((m) => m[2]));

  await Promise.all(
    [...sources].map(async (raw) => {
      const src = decodeAttribute(raw);
      if (resolveImageUrl(src, baseDir)?.protocol !== 'file:') return;
      const image = await loadImage(src, baseDir);
      if (image) replacements.set(raw, `data:${image.mime};base64,${image.data.toString('base64')}`);
    }),
  );

  return html.replace(pattern, (match, before, raw, after) =>
    replacements.has(raw) ? before + replacements.get(raw) + after : match,
  );
}

// Paper can't unfold a folded section, so the PDF shows them open.
const openDetails = (html) => html.replace(/<details\b(?![^>]*\sopen\b)/g, '<details open');

// syntax.css gives each ink as light-dark(light, dark) for the app's dark
// theme. Exports are light, and an exported page may be opened in a browser
// that doesn't know light-dark(): they get the light colour written out.
const lightOnly = (css) => css.replace(/light-dark\(\s*([^,()]+?)\s*,\s*[^()]+?\)/g, '$1');

/**
 * A complete HTML document around the sanitized preview HTML.
 * forPrint: images are read from disk (for the PDF renderer) and folded
 * sections are opened; otherwise images are embedded, so the page is one
 * shareable file.
 */
async function buildHtml({ bodyHtml, title, baseDir, forPrint }) {
  const [katexCss, exportCss, syntaxCss, body] = await Promise.all([
    mathCss(bodyHtml),
    fs.readFile(EXPORT_CSS, 'utf8'),
    fs.readFile(SYNTAX_CSS, 'utf8').then(lightOnly),
    forPrint ? openDetails(bodyHtml) : embedLocalImages(bodyHtml, baseDir),
  ]);
  const base =
    forPrint && baseDir ? `\n<base href="${escapeHtml(pathToFileURL(baseDir + path.sep).href)}">` : '';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>${base}
<style>
${katexCss}
${exportCss}
${syntaxCss}
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

module.exports = { buildHtml, escapeHtml };
