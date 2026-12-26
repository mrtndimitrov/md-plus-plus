'use strict';

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–',
  laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  middot: '·', times: '×', deg: '°', euro: '€', shy: '­',
};

/** Turns HTML entities in Markdown prose (&amp; &#169; &copy;) into characters. */
function decodeEntities(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return NAMED_ENTITIES[entity] ?? match;
    const codePoint = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    try {
      return String.fromCodePoint(codePoint);
    } catch {
      return match;
    }
  });
}

function stripTags(html) {
  return html.replace(/<[^>]*>/g, '');
}

/** Visible text of an inline token list, without Markdown syntax. */
function plainText(tokens) {
  return (tokens ?? [])
    .map((t) => {
      if (t.tokens) return plainText(t.tokens);
      if (t.type === 'html') return '';
      return decodeEntities(t.text ?? '');
    })
    .join('');
}

module.exports = { decodeEntities, stripTags, plainText };
