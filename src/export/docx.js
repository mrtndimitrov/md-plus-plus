'use strict';

const {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Tab,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  XmlComponent,
} = require('docx');
const { latexToMath, Math: Equation } = require('docx/math');
const { loadImage, Rasterizer } = require('./images');
const { highlightRuns, loadLanguages } = require('./code');
const { decodeEntities, stripTags } = require('./text');

// Sizes: twips (1/20 pt) for layout, half-points for font sizes.
const PAGE_SIZES = {
  A4: { width: 11906, height: 16838 },
  Letter: { width: 12240, height: 15840 },
};
const MARGIN = 1440; // 1 inch
const TWIPS_PER_PX = 15; // at 96 dpi
const INDENT_STEP = 720;

const COLOR = { ink: '1C2230', muted: '5D6470', rule: 'D9DDE3', link: '2F5FD0', codeBg: 'EEF0F2' };
const BODY_FONT = 'Georgia'; // installed with Windows, macOS and Office; has Cyrillic
const MONO_FONT = 'Consolas';
const SYMBOL_FONT = 'Segoe UI Symbol';

const HEADING_LEVELS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const WORD_IMAGE_TYPES = new Set(['png', 'jpg', 'gif', 'bmp']);

const heading = (size, extra = {}) => ({
  run: { font: BODY_FONT, size, bold: true, color: COLOR.ink, ...extra.run },
  paragraph: { spacing: { before: extra.before ?? 320, after: 120 }, keepNext: true, keepLines: true },
});

const STYLES = {
  default: {
    document: {
      run: { font: BODY_FONT, size: 22, color: COLOR.ink },
      paragraph: { spacing: { after: 160, line: 300 } },
    },
    heading1: heading(44, { before: 480 }),
    heading2: heading(32, { before: 400 }),
    heading3: heading(27),
    heading4: heading(24, { run: { italics: true } }),
    heading5: heading(22),
    heading6: heading(22, { run: { bold: false, italics: true, color: COLOR.muted } }),
    hyperlink: { run: { color: COLOR.link, underline: { type: UnderlineType.SINGLE, color: COLOR.link } } },
  },
};

function runProps(run) {
  return {
    bold: run.bold || undefined,
    italics: run.italics || undefined,
    strike: run.strike || undefined,
    color: run.link ? undefined : run.color,
    style: run.link ? 'Hyperlink' : undefined,
  };
}

const textRun = (text, run = {}) => new TextRun({ text, ...runProps(run) });

// Formulas become Word equations (Office Math), editable in Word. TeX that
// docx's converter doesn't know (\newcommand, an unknown command) stays as
// written, in the code font.
function equation(tex) {
  try {
    return new Equation({ children: latexToMath(tex) });
  } catch {
    return null;
  }
}

// A display formula: Word centres it and sets it in display style (limits
// above and below a sum, full-size fractions).
class DisplayEquation extends XmlComponent {
  constructor(math) {
    super('m:oMathPara');
    this.root.push(math);
  }
}

function orderedNumbering(reference, level, start) {
  return {
    reference,
    levels: Array.from({ length: 9 }, (_, i) => ({
      level: i,
      format: LevelFormat.DECIMAL,
      text: `%${i + 1}.`,
      start: i === level ? start : 1,
      alignment: AlignmentType.START,
      style: { paragraph: { indent: { left: INDENT_STEP * (i + 1), hanging: 360 } } },
    })),
  };
}

/** Walks marked's tokens and builds Word paragraphs, lists and tables. */
class DocxBuilder {
  constructor(images, contentWidth) {
    this.images = images;
    this.contentWidth = contentWidth; // twips
    this.numbering = [];
    this.orderedLists = 0;
  }

  blocks(tokens, ctx) {
    return tokens.flatMap((token) => this.block(token, ctx));
  }

  block(t, ctx) {
    switch (t.type) {
      case 'heading':
        return [new Paragraph({ heading: HEADING_LEVELS[t.depth - 1], children: this.inline(t.tokens) })];
      case 'paragraph':
      case 'text':
        return [this.paragraph(this.inline(t.tokens ?? [{ type: 'text', text: t.text }], ctx.run), ctx)];
      case 'code':
        if (/^math(?:\s|$)/.test(t.lang ?? '') && t.text.trim()) return [this.displayMath(t.text.trim(), ctx)];
        return [this.codeBlock(t.text, t.lang, ctx)];
      case 'mathBlock':
        return [this.displayMath(t.text, ctx)];
      case 'blockquote':
        return this.blocks(t.tokens, {
          ...ctx,
          quote: ctx.quote + 1,
          run: { ...ctx.run, italics: true, color: COLOR.muted },
        });
      case 'list':
        return this.list(t, ctx, ctx.listLevel ?? 0);
      case 'table':
        return [this.table(t), new Paragraph({ spacing: { after: 0 } })];
      case 'hr':
        return [
          new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR.rule, space: 1 } },
            spacing: { before: 240, after: 360 },
          }),
        ];
      case 'html': {
        const text = decodeEntities(stripTags(t.text)).trim();
        return text ? [this.paragraph([textRun(text, ctx.run)], ctx)] : [];
      }
      default:
        return []; // space, def, ...
    }
  }

  paragraph(children, ctx, extra = {}) {
    const left = (ctx.indent ?? 0) + ctx.quote * 360;
    return new Paragraph({
      children,
      ...(left ? { indent: { left } } : {}),
      ...(ctx.quote
        ? { border: { left: { style: BorderStyle.SINGLE, size: 18, color: COLOR.rule, space: 10 } } }
        : {}),
      ...extra,
    });
  }

  displayMath(tex, ctx) {
    const math = equation(tex);
    if (!math) return this.codeBlock(tex, null, ctx);
    return this.paragraph([new DisplayEquation(math)], ctx, { spacing: { before: 120, after: 200 } });
  }

  codeBlock(text, lang, ctx) {
    const padding = { style: BorderStyle.SINGLE, size: 1, color: COLOR.codeBg, space: 8 };
    const runs = [];
    for (const { text: piece, ...style } of highlightRuns(text, lang) ?? [{ text }]) {
      // A piece may span lines; each new line starts with a line break.
      piece
        .replace(/\t/g, '    ')
        .split('\n')
        .forEach((part, i) => {
          if (i === 0 && !part) return;
          runs.push(
            new TextRun({ text: part, font: MONO_FONT, size: 19, break: i > 0 ? 1 : undefined, ...style }),
          );
        });
    }
    return this.paragraph(
      runs,
      ctx,
      {
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLOR.codeBg },
        border: { top: padding, bottom: padding, left: padding, right: padding },
        spacing: { before: 120, after: 240, line: 264 },
      },
    );
  }

  list(list, ctx, level) {
    const out = [];
    let reference = null;
    if (list.ordered) {
      reference = `ordered-${++this.orderedLists}`;
      this.numbering.push(orderedNumbering(reference, level, Number(list.start) || 1));
    }
    const spacing = { after: list.loose ? 120 : 60 };

    for (const item of list.items) {
      let first = true;
      for (const child of item.tokens) {
        if (child.type === 'checkbox' || child.type === 'space') continue;
        if (child.type === 'list') {
          out.push(...this.list(child, ctx, level + 1));
          continue;
        }
        if (first && (child.type === 'text' || child.type === 'paragraph')) {
          const runs = this.inline(child.tokens ?? [{ type: 'text', text: child.text }], ctx.run);
          if (item.task) {
            const box = new TextRun({ children: [item.checked ? '☒' : '☐', new Tab()], font: SYMBOL_FONT });
            out.push(
              new Paragraph({
                children: [box, ...runs],
                indent: { left: INDENT_STEP * (level + 1), hanging: 360 },
                spacing,
              }),
            );
          } else {
            const marker = reference ? { numbering: { reference, level } } : { bullet: { level } };
            out.push(new Paragraph({ children: runs, spacing, ...marker }));
          }
        } else {
          // Further paragraphs, code blocks, quotes inside the item: indent to the item's text.
          out.push(...this.blocks([child], { ...ctx, indent: INDENT_STEP * (level + 1), listLevel: level + 1 }));
        }
        first = false;
      }
    }
    return out;
  }

  table(t) {
    const columns = t.header.length;
    const columnWidth = Math.floor(this.contentWidth / columns);
    const cell = (c, i, header) =>
      new TableCell({
        width: { size: columnWidth, type: WidthType.DXA },
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        borders: {
          top: NO_BORDER,
          left: NO_BORDER,
          right: NO_BORDER,
          bottom: header
            ? { style: BorderStyle.SINGLE, size: 12, color: COLOR.ink }
            : { style: BorderStyle.SINGLE, size: 4, color: COLOR.rule },
        },
        children: [
          new Paragraph({
            alignment: ALIGN[t.align[i]] ?? AlignmentType.LEFT,
            spacing: { after: 0 },
            children: this.inline(c.tokens, header ? { bold: true } : {}),
          }),
        ],
      });

    return new Table({
      width: { size: columnWidth * columns, type: WidthType.DXA },
      columnWidths: Array(columns).fill(columnWidth),
      borders: {
        top: NO_BORDER,
        bottom: NO_BORDER,
        left: NO_BORDER,
        right: NO_BORDER,
        insideHorizontal: NO_BORDER,
        insideVertical: NO_BORDER,
      },
      rows: [
        new TableRow({ tableHeader: true, children: t.header.map((c, i) => cell(c, i, true)) }),
        ...t.rows.map((row) => new TableRow({ children: row.map((c, i) => cell(c, i, false)) })),
      ],
    });
  }

  inline(tokens, run = {}) {
    const out = [];
    for (const t of tokens ?? []) {
      switch (t.type) {
        case 'text':
          if (t.tokens?.length) out.push(...this.inline(t.tokens, run));
          else out.push(textRun(decodeEntities(t.text).replace(/\n/g, ' '), run));
          break;
        case 'escape':
          out.push(textRun(decodeEntities(t.text), run));
          break;
        case 'strong':
          out.push(...this.inline(t.tokens, { ...run, bold: true }));
          break;
        case 'em':
          out.push(...this.inline(t.tokens, { ...run, italics: true }));
          break;
        case 'del':
          out.push(...this.inline(t.tokens, { ...run, strike: true }));
          break;
        case 'codespan': // code text is raw: no entity decoding
          out.push(
            new TextRun({
              ...runProps(run),
              text: t.text,
              font: MONO_FONT,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLOR.codeBg },
            }),
          );
          break;
        case 'br':
          out.push(new TextRun({ break: 1 }));
          break;
        case 'mathInline':
          out.push(equation(t.text) ?? new TextRun({ ...runProps(run), text: t.text, font: MONO_FONT }));
          break;
        case 'link':
          out.push(...this.link(t, run));
          break;
        case 'image':
          out.push(this.image(t));
          break;
        case 'html':
          if (/^<br\s*\/?>$/i.test(t.text.trim())) out.push(new TextRun({ break: 1 }));
          break; // other inline tags are dropped; their text arrives as separate tokens
        case 'checkbox':
          break;
        default:
          if (t.tokens) out.push(...this.inline(t.tokens, run));
          else if (t.text) out.push(textRun(decodeEntities(t.text), run));
      }
    }
    return out;
  }

  link(t, run) {
    const external = /^(https?:|mailto:)/i.test(t.href ?? '');
    const children = this.inline(t.tokens, { ...run, link: external });
    return external ? [new ExternalHyperlink({ link: t.href, children })] : children;
  }

  image(t) {
    const image = this.images.get(t.href);
    if (!image) return textRun(`[${t.text || 'image'}]`, { italics: true, color: COLOR.muted });
    const maxWidth = this.contentWidth / TWIPS_PER_PX;
    const scale = Math.min(1, maxWidth / image.size.width);
    return new ImageRun({
      type: image.type,
      data: image.data,
      transformation: {
        width: Math.round(image.size.width * scale),
        height: Math.round(image.size.height * scale),
      },
      altText: { name: t.text || 'image', title: t.title || t.text || '', description: t.text || '' },
    });
  }
}

/** Loads every image in the document; ones Word can't embed are converted to PNG. */
async function loadImages(tokens, baseDir, walkTokens) {
  const sources = new Set();
  walkTokens(tokens, (t) => {
    if (t.type === 'image') sources.add(t.href);
  });

  const images = new Map();
  const rasterizer = new Rasterizer();
  try {
    for (const src of sources) {
      const image = await loadImage(src, baseDir);
      if (!image) continue;
      if (WORD_IMAGE_TYPES.has(image.type) && image.size?.width > 0 && image.size?.height > 0) {
        images.set(src, image);
      } else {
        const png = await rasterizer.toPng(image).catch(() => null);
        if (png) images.set(src, png);
      }
    }
  } finally {
    rasterizer.dispose();
  }
  return images;
}

async function renderDocx({ tokens, title, baseDir, paper, walkTokens }) {
  const page = PAGE_SIZES[paper] ?? PAGE_SIZES.A4;
  const [images] = await Promise.all([loadImages(tokens, baseDir, walkTokens), loadLanguages()]);
  const builder = new DocxBuilder(images, page.width - 2 * MARGIN);
  const children = builder.blocks(tokens, { quote: 0, indent: 0, run: {} });

  const doc = new Document({
    title,
    creator: 'MD++',
    styles: STYLES,
    numbering: { config: builder.numbering },
    sections: [
      {
        properties: {
          page: { size: page, margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN } },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: COLOR.muted })],
              }),
            ],
          }),
        },
        children: children.length ? children : [new Paragraph({})],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

module.exports = { renderDocx };
