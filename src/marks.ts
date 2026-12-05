// The PDFs write their text in Helvetica, which has no ★, the memory
// checklists' mark. withMarks draws each ★ in a font that has it: a subset of
// DejaVu Sans Bold, bundled in fonts/ (its license is there too).
//
// pdfkit aligns each piece of a mixed-font line on its own, so the pieces of a
// centered title would overlap. A text with a ★ is wrapped, aligned and drawn
// here instead, a piece at a time, and measured here too, to match.

export const MEMORY_MARK = '★';

const MARKS = /(★+)/;
const MARK_FONT = 'MemoryMark';

// Webpack inlines the font as a data URL (webpack.config.js).
const markFontData: string = require('../fonts/DejaVuSans-Bold-Star.ttf');
const markFont = Buffer.from(markFontData.replace(/^data:[^,]*,/, ''), 'base64');

const hasMark = (str: unknown): str is string =>
  typeof str === 'string' && str.includes(MEMORY_MARK);
const pieces = (str: string) => str.split(MARKS).filter((piece) => piece !== '');

export function withMarks(doc: PDFKit.PDFDocument): PDFKit.PDFDocument {
  doc.registerFont(MARK_FONT, markFont);
  const d = doc as any;
  const text = d.text.bind(d);
  const heightOfString = d.heightOfString.bind(d);

  // The text's lines, wrapped at spaces to the width, and how to measure and
  // draw them: inFont switches to the text's own font, or the mark's.
  const measure = (str: string, opts: any) => {
    const font = d._font;
    const size: number = d._fontSize;
    const inFont = (mark: boolean) => {
      if (mark) {
        d.font(MARK_FONT).fontSize(size);
      } else {
        d._font = font;
        d.fontSize(size);
      }
    };
    const widthOf = (line: string) =>
      pieces(line).reduce((width, piece) => {
        inFont(MARKS.test(piece));
        return width + d.widthOfString(piece);
      }, 0);
    const width: number | undefined =
      opts.lineBreak === false ? undefined : opts.width;
    const lines: string[] = [];
    for (const paragraph of str.split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (width !== undefined && line && widthOf(next) > width) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
      }
      lines.push(line);
    }
    inFont(false);
    const lineHeight = d.currentLineHeight(true) + (opts.lineGap ?? 0);
    return { font, size, inFont, widthOf, lines, lineHeight };
  };

  d.heightOfString = (str: unknown, opts: any = {}) => {
    if (!hasMark(str)) {
      return heightOfString(str, opts);
    }
    const { lines, lineHeight } = measure(str, opts);
    return lines.length * lineHeight;
  };

  // text(str, [x, y], [options]), as pdfkit takes it. With `continued`, the
  // pen stays at the end of the line, for a text that goes on from it.
  d.text = (str: unknown, ...args: any[]) => {
    if (!hasMark(str)) {
      return text(str, ...args);
    }
    const opts =
      (typeof args[args.length - 1] === 'object' ? args.pop() : {}) || {};
    const x0: number = args[0] ?? d.x;
    let y: number = args[1] ?? d.y;
    const { font, size, inFont, widthOf, lines, lineHeight } = measure(str, opts);
    const width: number | undefined = opts.width;
    const ascent = (font.ascender / 1000) * size;
    let x = x0;
    lines.forEach((line, i) => {
      const lineWidth = widthOf(line);
      x = x0;
      if (width !== undefined && opts.align === 'center') {
        x += (width - lineWidth) / 2;
      } else if (width !== undefined && opts.align === 'right') {
        x += width - lineWidth;
      }
      for (const piece of pieces(line)) {
        inFont(MARKS.test(piece));
        text(piece, x, y + ascent, { lineBreak: false, baseline: 'alphabetic' });
        x += d.widthOfString(piece);
      }
      if (!(opts.continued && i === lines.length - 1)) {
        y += lineHeight;
      }
    });
    inFont(false);
    d.x = opts.continued ? x : x0;
    d.y = y;
    return d;
  };
  return doc;
}
