'use strict';

const { buildHtml } = require('./html');
const { renderPdf } = require('./pdf');
const { renderDocx } = require('./docx');
const { plainText } = require('./text');

const EXPORT_FORMATS = {
  pdf: { label: 'PDF', extension: 'pdf' },
  docx: { label: 'Word document', extension: 'docx' },
  html: { label: 'HTML page', extension: 'html' },
};

// A4, as md2pdf prints. (Guessing from the region format picked Letter for an
// en-US format on a machine in Bulgaria.)
const PAPER = 'A4';

// Markdown as the preview reads it, formulas included ($…$, $$…$$).
let markedPromise;
function loadMarked() {
  markedPromise ??= import('marked').then(
    ({ Marked }) => new Marked({ gfm: true, extensions: require('../shared/math-syntax').extensions }),
  );
  return markedPromise;
}

function documentTitle(tokens, fallback) {
  const heading =
    tokens.find((t) => t.type === 'heading' && t.depth === 1) ?? tokens.find((t) => t.type === 'heading');
  return (heading && plainText(heading.tokens).trim()) || fallback;
}

/**
 * Converts the current document to the given format.
 * markdown: editor text. html: the preview's sanitized HTML (for HTML and PDF).
 * baseDir: folder of the .md file, for relative images (null if unsaved).
 * Resolves to a Buffer with the file contents.
 */
async function exportDocument(format, { markdown, html, baseDir, fallbackTitle }) {
  const marked = await loadMarked();
  const tokens = marked.lexer(markdown);
  const title = documentTitle(tokens, fallbackTitle);

  if (format === 'docx') {
    return renderDocx({ tokens, title, baseDir, paper: PAPER, walkTokens: (t, cb) => marked.walkTokens(t, cb) });
  }
  const page = await buildHtml({ bodyHtml: html, title, baseDir, forPrint: format === 'pdf' });
  return format === 'pdf' ? renderPdf(page, { paper: PAPER, title }) : Buffer.from(page, 'utf8');
}

module.exports = { EXPORT_FORMATS, exportDocument };
