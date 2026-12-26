// Math in Markdown, as GitHub and most editors write it:
//   $x^2$            inline
//   $$ ... $$        a display formula: on its own lines, or inside a paragraph
//   ```math ... ```  a display formula (handled where code blocks are rendered)
// A $ opens inline math only when a non-space follows it and closes only after
// a non-space with no digit next, so "$5 and $10" stays text. \$ is a dollar.
//
// A marked extension shared by the preview (a <script> in the renderer, as the
// global mathSyntax) and the Word export (required in the main process). It
// renders placeholders, <… class="math" data-tex="…">, that the preview fills
// with KaTeX after sanitizing, so DOMPurify never sees KaTeX's markup.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.mathSyntax = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const escapeHtml = (text) =>
    text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /** Placeholder for a formula; its text is the TeX, shown if KaTeX can't run. */
  function placeholder(tex, display, tag = display ? 'div' : 'span') {
    const kind = display ? 'math-display' : 'math-inline';
    return `<${tag} class="math ${kind}" data-tex="${escapeHtml(tex)}">${escapeHtml(tex)}</${tag}>`;
  }

  // Formula text: anything but an unescaped $$ (or $, for inline math).
  const DISPLAY_BODY = String.raw`((?:\\[\s\S]|[^\\$]|\$(?!\$))+?)`;
  const BLOCK = new RegExp(String.raw`^ {0,3}\$\$${DISPLAY_BODY}\$\$[ \t]*(?:\n+|$)`);
  const INLINE_DISPLAY = new RegExp(String.raw`^\$\$${DISPLAY_BODY}\$\$`);
  const INLINE = /^\$(?![\s$])((?:\\[\s\S]|[^\\$])+?)(?<!\s)\$(?!\d)/;

  const mathBlock = {
    name: 'mathBlock',
    level: 'block',
    start(src) {
      return src.match(/^ {0,3}\$\$/m)?.index;
    },
    tokenizer(src) {
      const match = BLOCK.exec(src);
      if (match?.[1].trim()) return { type: 'mathBlock', raw: match[0], text: match[1].trim(), display: true };
      return undefined;
    },
    renderer(token) {
      return `${placeholder(token.text, true)}\n`;
    },
  };

  const mathInline = {
    name: 'mathInline',
    level: 'inline',
    start(src) {
      const index = src.indexOf('$');
      return index >= 0 ? index : undefined;
    },
    tokenizer(src) {
      let match = INLINE_DISPLAY.exec(src);
      if (match?.[1].trim()) return { type: 'mathInline', raw: match[0], text: match[1].trim(), display: true };
      match = INLINE.exec(src);
      if (match) return { type: 'mathInline', raw: match[0], text: match[1], display: false };
      return undefined;
    },
    renderer(token) {
      // A $$…$$ inside a paragraph still shows as a display formula, but a
      // <div> can't sit in a <p>, so it is a span (KaTeX makes it a block).
      return placeholder(token.text, token.display, 'span');
    },
  };

  return { extensions: [mathBlock, mathInline], placeholder };
});
