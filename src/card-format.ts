import PDFDocument from 'pdfkit';
import { withMarks } from './marks';
import {
  ChecklistFile,
  ChecklistItem_Type,
} from '../efis-editor/gen/ts/checklist';
import {
  AbstractChecklistFormat,
  ExportOptions,
} from '../efis-editor/src/model/formats/abstract-format';
import {
  CARD_COLORS,
  CARD_COLUMNS,
  CardBuild,
  CardColor,
  CardSide,
  CardSource,
  balanceColumns,
  cardLineItems,
  cardLineText,
  generateCard,
} from './card';

export interface CardRenderingOptions extends ExportOptions {
  // The card to build, from the checklist's sidecar. The compiler builds the
  // card format only for the cards a sidecar has.
  card?: CardSource;
}

interface Line {
  text: string;
  memory: boolean;
}

interface Block {
  head: string;
  color?: CardColor;
  lines: Line[];
}

// Half-letter, in points.
const W = 396;
const H = 612;
const M = 14; // margin
const G = 5; // gutter
const FS = 6.5; // line font size
const LH = 1.0; // space under a line

// A half-letter card, front and back: the port of aviation-checklists-fp's
// cards/make-card.js. The card is generated from the full checklist and its
// sidecar's spec (card.ts).
export class CardFormat extends AbstractChecklistFormat {
  async toProto(file: File): Promise<ChecklistFile> {
    throw new Error('Card to Proto conversion is not supported.');
  }

  async fromProto(
    checklistFile: ChecklistFile,
    options: CardRenderingOptions = {}
  ): Promise<File> {
    if (!options.card) {
      throw new Error('A card is generated from a sidecar: `cards` in <name>.sidecar.json');
    }
    const pdf = await renderCard(generateCard(options.card, checklistFile));
    return new File(
      [new Uint8Array(pdf)],
      `${options.card.name}.card.pdf`,
      { type: 'application/pdf' }
    );
  }
}

function renderCard(card: CardBuild): Promise<Buffer> {
  const { layout, sourceDate, sourceRev } = card;
  const stamp =
    process.env['BUILD_STAMP'] ||
    'Local build ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + 'Z';
  const draft = process.env['CHECKLIST_DRAFT'] !== '0';
  const provenance =
    (sourceRev ? `Rev ${sourceRev} (${sourceDate})` : `Checklist dated ${sourceDate}`) +
    ' · ' +
    stamp;

  // A section's lines and its items are made together, so they line up one for
  // one.
  const block = (title: string): Block => {
    const section = layout.sections[title];
    return {
      head: title,
      color: section.color,
      lines: cardLineItems(section.items).map((item, i) => ({
        text: cardLineText(item),
        memory: section.lines[i].memory,
      })),
    };
  };

  const problems: string[] = [];
  const doc = withMarks(
    new PDFDocument({
      size: [W, H],
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      autoFirstPage: false,
    })
  );
  const buffers: Buffer[] = [];
  doc.on('data', (chunk) => buffers.push(chunk));
  const done = new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(buffers)))
  );

  const colorOf = (color?: CardColor) => (color ? CARD_COLORS[color] : '#333');

  // A section: its head in a band of its color, then its lines. Each run of
  // memory items is boxed. Returns where the next section starts. Without
  // `draw`, it only measures the section.
  function fit(
    x: number,
    y: number,
    w: number,
    b: Block,
    limit: number,
    label: string,
    draw = true
  ) {
    doc.font('Helvetica-Bold').fontSize(6.4);
    if (draw) {
      doc.rect(x, y, w, 9.5).fill(colorOf(b.color));
      doc.fillColor('#fff').text(b.head, x + 2, y + 1.9, { width: w - 4, lineBreak: false });
    }
    y += 11.5;
    doc.font('Helvetica').fontSize(FS);
    if (draw) {
      doc.fillColor('#000');
    }
    let boxTop: number | null = null;
    const closeBox = () => {
      if (boxTop !== null) {
        if (draw) {
          doc
            .rect(x, boxTop - 1, w, y - boxTop + 1.2)
            .lineWidth(0.6)
            .strokeColor('#b3261e')
            .stroke();
        }
        boxTop = null;
        y += 1.6;
      }
    };
    for (const { text, memory } of b.lines) {
      if (memory && boxTop === null) {
        y += 1.4;
        boxTop = y;
      }
      if (!memory) {
        closeBox();
      }
      const h = doc.heightOfString(text, { width: w - (memory ? 4 : 2) });
      if (draw) {
        doc.fillColor('#000');
        if (y + h < H - 2) {
          doc.text(text, x + (memory ? 2 : 1), y, { width: w - (memory ? 4 : 2) });
        }
      }
      y += h + LH;
    }
    closeBox();
    if (draw && y > limit) {
      problems.push(`${label} "${b.head}" overflows its space by ${(y - limit).toFixed(0)} pt`);
    }
    return y + 3;
  }

  const columnWidth = (n: number) => (W - 2 * M - (n - 1) * G) / n;

  // A page's columns: its `columns`, or its sections balanced across the
  // page's columns, by their heights. The build says how it split them, as
  // `columns` that keep the split.
  function columnsOf(side: CardSide): string[][] {
    const given = layout[side].columns;
    if (given) {
      return given;
    }
    const titles = layout.flow[side] ?? [];
    const n = CARD_COLUMNS[side];
    const w = columnWidth(n);
    const counts = balanceColumns(
      titles.map((title) => fit(0, 0, w, block(title), Infinity, '', false)),
      n
    );
    let at = 0;
    const columns = counts.map((count) => titles.slice(at, (at += count)));
    console.log(
      `${card.sidecarFile}: card "${card.name}": the ${side}'s columns, balanced: ` +
        JSON.stringify(columns)
    );
    return columns;
  }

  function cols(columns: string[][], top: number, limit: number, label: string) {
    const n = columns.length;
    const w = columnWidth(n);
    columns.forEach((titles, i) => {
      let y = top;
      for (const title of titles) {
        y = fit(M + i * (w + G), y, w, block(title), limit, `${label} column ${i + 1}:`);
      }
    });
  }

  function header(title: string, subtitle: string) {
    doc.rect(0, 0, W, 16).fill('#12233f');
    doc
      .fillColor('#fff')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(title, M, 4, { lineBreak: false, continued: draft });
    if (draft) {
      doc.fillColor('#ff9a3c').text('   DRAFT', { lineBreak: false });
    }
    doc
      .fillColor('#fff')
      .font('Helvetica')
      .fontSize(6)
      .text(
        (sourceRev ? `Rev ${sourceRev} · ` : 'Checklist dated ') + sourceDate,
        W - M - 110,
        5.5,
        { width: 110, align: 'right', lineBreak: false }
      );
    doc
      .fillColor('#666')
      .font('Helvetica')
      .fontSize(5)
      .text(
        'Source: ' + provenance + (draft ? ' · DRAFT: not for operational use' : ''),
        M,
        H - 7.5,
        { width: W - 2 * M, align: 'right', lineBreak: false }
      );
    doc.y = 18.5;
    doc.font('Helvetica').fontSize(5.6).fillColor('#222').text(subtitle, M, 18.5, {
      width: W - 2 * M,
    });
  }

  // Front: the normal procedures in columns, then a band with the speeds in
  // three columns, and the boxes side by side under it.
  const { front, back } = layout;

  // The speeds: a heading item starts a group. With no headings, the lines are
  // split evenly across the three columns; with headings, whole groups are.
  const w3 = (W - 2 * M - 2 * G) / 3;
  const groups: { head: string; lines: string[] }[] = [];
  let current: { head: string; lines: string[] } | null = null;
  for (const item of layout.sections[front.speeds].items) {
    if (item.type === ChecklistItem_Type.ITEM_TITLE) {
      current = { head: item.prompt, lines: [] };
      groups.push(current);
    } else {
      if (!current) {
        current = { head: '', lines: [] };
        groups.push(current);
      }
      current.lines.push(cardLineText(item));
    }
  }
  let speedColumns: { head: string; lines: string[] }[][];
  if (groups.length === 1 && !groups[0].head) {
    const lines = groups[0].lines;
    const k = Math.ceil(lines.length / 3);
    speedColumns = [0, 1, 2].map((i) => [
      { head: '', lines: lines.slice(i * k, (i + 1) * k) },
    ]);
  } else {
    const total = groups.reduce((sum, g) => sum + g.lines.length + 1.6, 0);
    speedColumns = [[], [], []];
    let acc = 0;
    for (const g of groups) {
      const i = Math.min(2, Math.floor(acc / (total / 3) + 0.0001));
      speedColumns[i].push(g);
      acc += g.lines.length + 1.6;
    }
  }

  // A column of the speeds, from y: returns where it ends. With `draw` false,
  // it only measures.
  const speedColumn = (
    column: { head: string; lines: string[] }[],
    x: number,
    y: number,
    draw: boolean
  ) => {
    for (const g of column) {
      if (g.head) {
        if (draw) {
          doc
            .font('Helvetica-Bold')
            .fontSize(5.9)
            .fillColor('#444')
            .text(g.head, x, y, { width: w3, lineBreak: false });
        }
        y += 7.4;
      }
      doc.font('Helvetica').fontSize(6.1);
      if (draw) {
        doc.fillColor('#000');
      }
      for (const line of g.lines) {
        const h = doc.heightOfString(line, { width: w3 });
        if (draw) {
          doc.text(line, x, y, { width: w3 });
        }
        y += h + 0.8;
      }
      y += 2;
    }
    return y;
  };

  // With no bandHeight, the band fits the speeds, as make-card.js sized it:
  // 9 pt for their heading, their tallest column, and 6 pt. Boxes add the
  // tallest box, its lines 2 pt from its edges.
  const n = front.boxes.length;
  const bw = (W - 2 * M - (n - 1) * G) / n;
  const tallest = Math.max(...speedColumns.map((column) => speedColumn(column, 0, 0, false)));
  const boxesHeight =
    n === 0
      ? 0
      : Math.max(
          ...front.boxes.map((title) => fit(0, 0, bw - 4, block(title), H, '', false) - 3)
        ) + 4;
  const bandHeight = front.bandHeight ?? 9 + tallest + 6 + boxesHeight;

  doc.addPage();
  header(front.title, front.subtitle);
  const colLimit = H - M - bandHeight;
  cols(columnsOf('front'), 32, colLimit, 'front');
  let by = colLimit + 4;
  doc.moveTo(M, by - 2).lineTo(W - M, by - 2).lineWidth(0.5).strokeColor('#999').stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(6.4)
    .fillColor('#12233f')
    .text(front.speeds.toUpperCase(), M, by, { lineBreak: false });
  const top = by + 9;
  let maxY = top;
  speedColumns.forEach((column, i) => {
    maxY = Math.max(maxY, speedColumn(column, M + i * (w3 + G), top, true));
  });
  by = maxY + 2;
  front.boxes.forEach((title, i) => {
    const b = block(title);
    const bx = M + i * (bw + G);
    doc.rect(bx, by, bw, H - M - by).lineWidth(0.6).strokeColor(colorOf(b.color)).stroke();
    fit(bx + 2, by + 2, bw - 4, b, H - M, `front box ${i + 1}:`);
  });

  // Back: the emergency procedures in columns, and a data strip at the foot.
  doc.addPage();
  header(back.title, back.subtitle);
  cols(columnsOf('back'), 32, H - M - 70, 'back');
  const dy = H - M - 62;
  doc.moveTo(M, dy - 2).lineTo(W - M, dy - 2).lineWidth(0.5).strokeColor('#999').stroke();
  fit(M, dy, W - 2 * M, block(back.data), H, 'back data:');
  doc.end();

  return done.then((pdf) => {
    if (problems.length > 0) {
      throw new Error(
        `${card.sidecarFile}: the card doesn't fit:\n  ` + problems.join('\n  ')
      );
    }
    return pdf;
  });
}
