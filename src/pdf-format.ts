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
import { BlockLayouts, blockFor } from './sidecar';

export interface PdfRenderingOptions extends ExportOptions {
  outputGroupHeading: boolean;
  maxIndentedTextHeight: number;
  colorHeading: string;
  colorEmergency: string;
  colorAbnormal: string;
  fontSize: number;
  // From the checklist file's sidecar: checklist title prefix -> layout.
  blocks: BlockLayouts;
  // From the sidecar too: an image file for the header, left of the title.
  logo?: string;
}

const DEFAULT_OPTIONS: PdfRenderingOptions = {
  outputGroupHeading: false,
  maxIndentedTextHeight: 40,
  colorHeading: '#0000FF',
  colorEmergency: '#FF0000',
  colorAbnormal: '#CF3400',
  fontSize: 9,
  blocks: {},
};

export class PdfFormat extends AbstractChecklistFormat {
  private _options: PdfRenderingOptions = DEFAULT_OPTIONS;

  async toProto(file: File): Promise<ChecklistFile> {
    throw new Error('PDF to Proto conversion is not supported.');
  }

  async fromProto(
    checklistFile: ChecklistFile,
    options: Partial<PdfRenderingOptions> = {}
  ): Promise<File> {
    this._options = { ...DEFAULT_OPTIONS, ...options };
    const pdfBuffer = await this.generatePdf(checklistFile);
    const fileName = `${checklistFile.metadata?.name}.4col.pdf`;
    const pdfUint8Array = new Uint8Array(pdfBuffer);
    return new File([pdfUint8Array], fileName, { type: 'application/pdf' });
  }

  private async generatePdf(checklist: ChecklistFile): Promise<Buffer> {
    // The header prints the copyright. A note that repeats it (a build may
    // stamp one at the top of a checklist, for formats with no header) is
    // left out here. The other formats are built from the same checklist, so
    // it's filtered in a copy.
    const copyright = checklist.metadata?.copyrightInfo?.trim() || '';
    const repeatsCopyright = (item: any) =>
      copyright !== '' &&
      item.type === ChecklistItem_Type.ITEM_NOTE &&
      item.prompt.trim().startsWith(copyright);
    const groups = checklist.groups.map((group) => ({
      ...group,
      checklists: group.checklists.map((checklistInGroup) => ({
        ...checklistInGroup,
        items: checklistInGroup.items.filter((item) => !repeatsCopyright(item)),
      })),
    }));

    return new Promise((resolve) => {
      const doc = withMarks(
        new PDFDocument({
          size: 'LETTER',
          layout: 'landscape',
          margins: { top: 20, bottom: 20, left: 15, right: 15 },
        })
      );

      const buffers: Buffer[] = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));

      // Column layout
      const numColumns = 4;
      const gutterWidth = 10;
      const centerGutterWidth = 2 * gutterWidth;
      const pageContentWidth =
        doc.page.width - doc.page.margins.left - doc.page.margins.right;
      // Total gutter width is 2 normal gutters and one double-width center gutter
      const totalGutterWidth = 2 * gutterWidth + centerGutterWidth;
      const columnWidth = (pageContentWidth - totalGutterWidth) / numColumns;

      const getColumnX = (col: number) => {
        let x = doc.page.margins.left;
        for (let i = 0; i < col; i++) {
          x += columnWidth;
          // Gutter after column 2 (index 1) is wider.
          if (i === 1) {
            x += centerGutterWidth;
          } else {
            x += gutterWidth;
          }
        }
        return x;
      };

      // Header
      const headerWidth = columnWidth * 2 + gutterWidth;
      const headerX = getColumnX(0);
      let headerY = doc.page.margins.top;

      doc
        .moveTo(headerX, headerY)
        .lineTo(headerX + headerWidth, headerY)
        .lineWidth(0.5)
        .strokeColor(this._options.colorHeading)
        .stroke();
      headerY += 7;

      // A logo sits left of the title and aircraft lines, which are centered
      // in the rest. The copyright spans the header's width, under both.
      const logoHeight = 30;
      const logoGap = 6;
      const logo = this._options.logo
        ? (doc as any).openImage(this._options.logo)
        : undefined;
      const logoWidth = logo ? (logoHeight * logo.width) / logo.height : 0;
      const textX = logo ? headerX + logoWidth + logoGap : headerX;
      const textWidth = headerX + headerWidth - textX;

      doc
        .fillColor(this._options.colorHeading)
        .fontSize(14)
        .font('Helvetica-Bold')
        .text(checklist.metadata?.makeAndModel || '', textX, headerY, {
          width: textWidth,
          align: 'center',
        });
      doc
        .fontSize(10)
        .font('Helvetica')
        .text(checklist.metadata?.aircraftInfo || '', textX, doc.y, {
          width: textWidth,
          align: 'center',
        });
      doc.fillColor('black');
      if (logo) {
        // Centered on the lines beside it, or under their top when they're
        // shorter.
        const textHeight = doc.y - headerY;
        doc.image(
          logo,
          headerX,
          headerY + Math.max(0, (textHeight - logoHeight) / 2),
          { height: logoHeight }
        );
        doc.y = Math.max(doc.y, headerY + logoHeight);
      }
      if (copyright) {
        doc
          .fontSize(6.5)
          .fillColor('#444444')
          .text(copyright, headerX, doc.y + 1, {
            width: headerWidth,
            align: 'center',
          });
        doc.fillColor('black');
      }

      headerY = doc.y + 5;
      doc
        .moveTo(headerX, headerY)
        .lineTo(headerX + headerWidth, headerY)
        .lineWidth(0.5)
        .strokeColor(this._options.colorHeading)
        .stroke();
      doc.y = headerY + 10;

      let currentColumn = 0;
      const startY = doc.y;
      let y = startY;
      const pageBottom = doc.page.height - doc.page.margins.bottom;
      let pageNumber = 1;

      const moveToNextColumn = () => {
        currentColumn++;
        if (currentColumn >= numColumns) {
          doc.addPage();
          pageNumber++;
          currentColumn = 0;
          y = doc.page.margins.top;
        } else {
          if (pageNumber === 1 && currentColumn >= 2) {
            y = doc.page.margins.top;
          } else {
            y = pageNumber === 1 ? startY : doc.page.margins.top;
          }
        }
      };

      const checkSpace = (height: number) => {
        if (y + height >= pageBottom) {
          moveToNextColumn();
        }
      };

      const calculateItemHeight = (
        item: any,
        doc: PDFKit.PDFDocument,
        itemWidth: number
      ): number => {
        let itemHeight = 0;
        doc.fontSize(this._options.fontSize);
        switch (item.type) {
          case ChecklistItem_Type.ITEM_TITLE:
            doc.font('Helvetica-Bold');
            itemHeight =
              doc.heightOfString(item.prompt, {
                width: itemWidth,
              }) + 3;
            break;
          case ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE:
            doc.font('Helvetica');
            let responseWidth = doc.widthOfString(item.expectation) + 4;
            let challengeWidth = itemWidth - responseWidth;
            if (challengeWidth < itemWidth * 0.3) {
              challengeWidth = itemWidth * 0.3;
              responseWidth = itemWidth - challengeWidth;
            }
            const challengeHeight = doc.heightOfString(item.prompt, {
              width: challengeWidth,
            });
            doc.font('Helvetica');
            const responseHeight = doc.heightOfString(item.expectation, {
              width: responseWidth,
            });
            itemHeight = Math.max(challengeHeight, responseHeight);
            break;
          case ChecklistItem_Type.ITEM_PLAINTEXT:
            doc.font('Helvetica');
            itemHeight = doc.heightOfString(item.prompt, {
              width: itemWidth,
            });
            break;
          case ChecklistItem_Type.ITEM_WARNING:
            doc.font('Helvetica-Oblique');
            itemHeight = doc.heightOfString(`WARNING: ${item.prompt}`, {
              width: itemWidth,
            });
            break;
          case ChecklistItem_Type.ITEM_NOTE:
            doc.font('Helvetica-Oblique');
            itemHeight = doc.heightOfString(`NOTE: ${item.prompt}`, {
              width: itemWidth,
            });
            break;
          case ChecklistItem_Type.ITEM_SPACE:
            itemHeight = 4;
            break;
        }
        return itemHeight;
      };

      const calculateChecklistHeight = (
        checklistInGroup: any,
        doc: PDFKit.PDFDocument,
        columnWidth: number
      ): number => {
        let totalHeight = 0;
        if (checklistInGroup.title) {
          const checklistTitle = checklistInGroup.title.toUpperCase();
          doc.font('Helvetica-Bold').fontSize(this._options.fontSize);
          totalHeight +=
            doc.heightOfString(checklistTitle, {
              width: columnWidth,
              align: 'center',
            }) + 5;
        }

        for (const item of checklistInGroup.items) {
          const indent = (item.indent || 0) * 10;
          const itemWidth = columnWidth - indent;
          const itemHeight = calculateItemHeight(item, doc, itemWidth);
          if (item.type === ChecklistItem_Type.ITEM_SPACE) {
            totalHeight += 4;
          } else if (item.type === ChecklistItem_Type.ITEM_TITLE) {
            totalHeight += itemHeight + 3;
          } else {
            totalHeight += itemHeight + 2;
          }
        }
        totalHeight += 8; // space after checklist
        return totalHeight;
      };

      // A checklist drawn as a reference table: a ruled box in the group's
      // color, with the title in a filled band, and each line as a row split
      // at its first number, the label bold on the left and the rest from a
      // shared column edge, so the numbers line up.
      const drawTable = (checklistInGroup: any, color: string) => {
        const pad = 3;
        const rowGap = 1;
        const innerWidth = columnWidth - 2 * pad;
        const fontSize = this._options.fontSize;

        type Row = {
          label?: string;
          text: string;
          font: string;
          color?: string;
          height: number;
        };
        const toRow = (item: any): Row | undefined => {
          switch (item.type) {
            case ChecklistItem_Type.ITEM_SPACE:
              return undefined;
            case ChecklistItem_Type.ITEM_TITLE:
              return { text: item.prompt, font: 'Helvetica-Bold', height: 0 };
            case ChecklistItem_Type.ITEM_WARNING:
              return {
                text: `WARNING: ${item.prompt}`,
                font: 'Helvetica-Oblique',
                color: 'red',
                height: 0,
              };
            case ChecklistItem_Type.ITEM_NOTE:
              return {
                text: `NOTE: ${item.prompt}`,
                font: 'Helvetica-Oblique',
                height: 0,
              };
            case ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE:
              return {
                label: item.prompt,
                text: item.expectation,
                font: 'Helvetica',
                height: 0,
              };
          }
          // Split at the first word that starts with a digit: "VNE 179 (red
          // line)" is "VNE" and "179 (red line)".
          const match = /^(.*?\S)\s+(\d.*)$/.exec(item.prompt);
          return match
            ? { label: match[1], text: match[2], font: 'Helvetica', height: 0 }
            : { text: item.prompt, font: 'Helvetica', height: 0 };
        };
        // An ITEM_SPACE is a gap, with no row.
        const rows: (Row | undefined)[] = checklistInGroup.items.map(toRow);

        doc.fontSize(fontSize).font('Helvetica-Bold');
        let labelWidth = 0;
        for (const row of rows) {
          if (row?.label !== undefined) {
            labelWidth = Math.max(labelWidth, doc.widthOfString(row.label));
          }
        }
        labelWidth = Math.min(labelWidth + 4, innerWidth * 0.4);
        const valueX = pad + labelWidth;
        const valueWidth = innerWidth - labelWidth;

        const spaceHeight = 3;
        for (const row of rows) {
          if (!row) {
            continue;
          }
          doc.font(row.font);
          let height = doc.heightOfString(row.text, {
            width: row.label === undefined ? innerWidth : valueWidth,
          });
          if (row.label !== undefined) {
            doc.font('Helvetica-Bold');
            height = Math.max(
              height,
              doc.heightOfString(row.label, { width: labelWidth - 4 })
            );
          }
          row.height = height + rowGap;
        }

        const title = (checklistInGroup.title || '').toUpperCase();
        doc.font('Helvetica-Bold').fontSize(fontSize);
        const bandHeight = title
          ? doc.heightOfString(title, { width: innerWidth, align: 'center' }) +
            2 * 2
          : 0;
        const tableHeight =
          bandHeight +
          rows.reduce((sum, row) => sum + (row ? row.height : spaceHeight), 0) +
          2 * pad;
        const columnHeight = pageBottom - doc.page.margins.top;
        if (y + tableHeight >= pageBottom && tableHeight <= columnHeight) {
          moveToNextColumn();
        }

        let boxTop = y;
        const openBox = (continued: boolean) => {
          boxTop = y;
          if (bandHeight) {
            const x = getColumnX(currentColumn);
            doc.rect(x, y, columnWidth, bandHeight).fillColor(color).fill();
            doc
              .fillColor('white')
              .font('Helvetica-Bold')
              .fontSize(fontSize)
              .text(continued ? `${title} (CONT.)` : title, x + pad, y + 2, {
                width: innerWidth,
                align: 'center',
              });
          }
          y += bandHeight + pad;
        };
        const closeBox = () => {
          y += pad - rowGap;
          doc
            .rect(getColumnX(currentColumn), boxTop, columnWidth, y - boxTop)
            .lineWidth(0.75)
            .strokeColor(color)
            .stroke();
          doc.fillColor('black');
        };

        openBox(false);
        for (const row of rows) {
          if (!row) {
            y += spaceHeight;
            continue;
          }
          if (y + row.height + pad >= pageBottom) {
            closeBox();
            moveToNextColumn();
            openBox(true);
          }
          const x = getColumnX(currentColumn);
          doc.fontSize(fontSize).fillColor(row.color || 'black');
          if (row.label !== undefined) {
            doc
              .font('Helvetica-Bold')
              .text(row.label, x + pad, y, { width: labelWidth - 4 });
            doc.font(row.font).text(row.text, x + valueX, y, {
              width: valueWidth,
            });
          } else {
            doc
              .font(row.font)
              .text(row.text, x + pad, y, { width: innerWidth });
          }
          y += row.height;
        }
        closeBox();
        y += 8; // space after checklist
      };

      for (const group of groups) {
        let groupCategoryColor = this._options.colorHeading;
        switch (group.category) {
          case 2:
            // abnormal
            groupCategoryColor = this._options.colorAbnormal;
            break;
          case 3:
            // emergency
            groupCategoryColor = this._options.colorEmergency;
            break;
        }

        if (this._options.outputGroupHeading) {
          const groupTitle = group.title.toUpperCase();
          doc.font('Helvetica-Bold').fontSize(10);
          const groupTitleHeight = doc.heightOfString(groupTitle, {
            width: columnWidth,
            underline: true,
          });
          checkSpace(groupTitleHeight + 5);
          doc
            .fillColor(groupCategoryColor)
            .text(groupTitle, getColumnX(currentColumn), y, {
              width: columnWidth,
              underline: true,
            });
          doc.fillColor('black');
          y += groupTitleHeight + 5;
        }

        for (const checklistInGroup of group.checklists) {
          if (
            blockFor(this._options.blocks, checklistInGroup.title)?.style ===
            'table'
          ) {
            drawTable(checklistInGroup, groupCategoryColor);
            continue;
          }
          const checklistHeight = calculateChecklistHeight(
            checklistInGroup,
            doc,
            columnWidth
          );
          const remainingHeight = pageBottom - y;

          if (
            /* if current column has less than 30% height remaining, and
               remaining checklist is < 50% */
            remainingHeight < pageBottom * 0.3 &&
            remainingHeight < checklistHeight * 0.5
          ) {
            moveToNextColumn();
          }

          if (checklistInGroup.title) {
            const checklistTitle = checklistInGroup.title.toUpperCase();
            doc.font('Helvetica-Bold').fontSize(this._options.fontSize);
            const checklistTitleHeight = doc.heightOfString(checklistTitle, {
              width: columnWidth,
              align: 'center',
            });
            checkSpace(checklistTitleHeight + 5);
            doc
              .fillColor(groupCategoryColor)
              .text(checklistTitle, getColumnX(currentColumn), y, {
                width: columnWidth,
                align: 'center',
              });
            doc.fillColor('black');
            y += checklistTitleHeight + 5;
          }

          for (let i = 0; i < checklistInGroup.items.length; i++) {
            const item = checklistInGroup.items[i];
            const nextItem =
              i + 1 < checklistInGroup.items.length
                ? checklistInGroup.items[i + 1]
                : null;

            const indent = (item.indent || 0) * 10;
            const itemWidth = columnWidth - indent;

            let itemHeight = calculateItemHeight(item, doc, itemWidth);

            if (
              ((item.indent || 0) > 0 ||
                item.type == ChecklistItem_Type.ITEM_WARNING ||
                item.type == ChecklistItem_Type.ITEM_PLAINTEXT) &&
              itemHeight > this._options.maxIndentedTextHeight
            ) {
              // Skip items that are indented and over max permitted height.
              continue;
            }
            // A title near a column's foot moves to the next column, over
            // its items. A checklist's last title (say, COMPLETE) has none,
            // so it stays with the checklist it ends.
            if (
              item.type == ChecklistItem_Type.ITEM_TITLE &&
              nextItem &&
              itemHeight * 2 + y >= pageBottom
            ) {
              console.log(item.prompt, 'spilling over');
              moveToNextColumn();
            }
            checkSpace(itemHeight);
            const itemX = getColumnX(currentColumn) + indent;

            // Render item
            doc.fontSize(this._options.fontSize);
            switch (item.type) {
              case ChecklistItem_Type.ITEM_TITLE:
                doc
                  .font('Helvetica-Bold')
                  .text(item.prompt, itemX, y + 3, { width: itemWidth });
                doc.fillColor('black');
                y += itemHeight + 3;
                break;
              case ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE:
                doc.font('Helvetica');
                let responseWidth = doc.widthOfString(item.expectation) + 4;
                let challengeWidth = itemWidth - responseWidth;
                if (challengeWidth < itemWidth * 0.3) {
                  challengeWidth = itemWidth * 0.3;
                  responseWidth = itemWidth - challengeWidth;
                }
                const responseX = itemX + challengeWidth;

                doc
                  .font('Helvetica')
                  .text(item.prompt, itemX, y, { width: challengeWidth });

                doc
                  .font('Helvetica') // Not bold
                  .text(item.expectation, responseX, y, {
                    width: responseWidth,
                    align: 'right',
                  });

                y += itemHeight + 2;
                break;
              case ChecklistItem_Type.ITEM_PLAINTEXT:
                doc
                  .font('Helvetica')
                  .text(item.prompt, itemX, y, { width: itemWidth });
                y += itemHeight + 2;
                break;
              case ChecklistItem_Type.ITEM_WARNING:
                doc
                  .font('Helvetica-Oblique')
                  .fillColor('red')
                  .text(`WARNING: ${item.prompt}`, itemX, y, {
                    width: itemWidth,
                  });
                doc.fillColor('black');
                y += itemHeight + 2;
                break;
              case ChecklistItem_Type.ITEM_NOTE:
                doc
                  .font('Helvetica-Oblique')
                  .text(`NOTE: ${item.prompt}`, itemX, y, { width: itemWidth });
                y += itemHeight + 2;
                break;
              case ChecklistItem_Type.ITEM_SPACE:
                y += 4;
                break;
            }

            let drawLine = true;
            if (nextItem && (nextItem.indent || 0) > (item.indent || 0)) {
              drawLine = false;
            }
            if (
              item.type == ChecklistItem_Type.ITEM_SPACE ||
              item.type == ChecklistItem_Type.ITEM_TITLE
            ) {
              drawLine = false;
            }

            if (drawLine) {
              const lineY = y - 3;
              doc
                .moveTo(getColumnX(currentColumn), lineY)
                .lineTo(getColumnX(currentColumn) + columnWidth, lineY)
                .lineWidth(0.25)
                .strokeColor('#888888')
                .stroke();
            }
          }
          y += 8; // space after checklist
        }
      }

      doc.end();
    });
  }
}
