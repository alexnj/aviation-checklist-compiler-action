// check-memory.mjs <efis-editor dir> <output dir>: checks how each format
// marks memory.json's memory checklists, which its sidecar lists. The PDFs,
// ForeFlight, Garmin Pilot and CSV put ★ before their titles, and the PDFs
// draw it in the bundled font. Garmin's .ace puts *, and has no ★ left, not
// even in the note that explains the mark. A checklist not in the list has
// no mark.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createDecipheriv } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import fs from 'node:fs';

const [efisEditor, outDir] = process.argv.slice(2);
const require = createRequire(path.resolve(efisEditor, 'package.json'));
const pdfjs = await import(
  pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'))
);
const read = (ext) => fs.readFileSync(path.join(outDir, `memory.${ext}`));

let failed = false;
const check = (ok, what) => {
  if (!ok) {
    console.log(`::error::${outDir}: ${what}`);
    failed = true;
  } else {
    console.log(`ok: ${what}`);
  }
};

// The text of each line of a PDF's pages, in order, with the pieces of a line
// joined: a ★ is a piece of its own, in another font.
async function pdfLines(ext) {
  const data = read(ext);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 })
    .promise;
  const lines = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const rows = new Map();
    for (const item of (await page.getTextContent()).items) {
      if (!item.str) continue;
      const y = Math.round(item.transform[5]);
      rows.set(y, [...(rows.get(y) ?? []), item]);
    }
    for (const [, items] of [...rows].sort(([a], [b]) => b - a)) {
      items.sort((a, b) => a.transform[4] - b.transform[4]);
      lines.push({ text: items.map((item) => item.str).join(''), items });
    }
  }
  return { data, lines };
}

const fourCol = await pdfLines('4col.pdf');
const has = (lines, text) => lines.some((line) => line.text === text);
check(
  has(fourCol.lines, '★ ENGINE FIRE IN FLIGHT'),
  '4col: ★ before a memory checklist'
);
check(
  has(fourCol.lines, '★ ENGINE FAILURE DURING TAKEOFF'),
  '4col: ★ before a memory checklist with a checkout mark, its title wrapped'
);
check(has(fourCol.lines, 'ELECTRICAL FIRE'), '4col: no mark on another checklist');
check(
  fourCol.lines.some((line) => line.text.startsWith('NOTE: ★ before a title')),
  '4col: the ★ in a note'
);
const titleLine = fourCol.lines.find((line) => line.text === '★ ENGINE FIRE IN FLIGHT');
const [star, title] = titleLine?.items.filter((item) => item.str.trim()) ?? [];
check(
  star && title && star.transform[4] + star.width <= title.transform[4] + 0.01,
  "4col: the ★ doesn't overlap the title"
);
for (const [ext, pdf] of [['4col', fourCol], ['card', await pdfLines('card.pdf')]]) {
  check(
    pdf.data.includes('DejaVuSans-Bold'),
    `${ext}: the ★ is drawn in the bundled font`
  );
  check(
    !pdf.lines.some((line) => line.text.includes('Â')),
    `${ext}: no ★ drawn in Helvetica (as $Â)`
  );
  if (ext === 'card') {
    check(
      has(pdf.lines, 'Boxed items are memory items (★ in the checklist).'),
      'card: the ★ in the subtitle'
    );
  }
}

// ForeFlight's file is encrypted (efis-editor's foreflight-utils.ts), and
// Garmin Pilot's is a gzipped tar: both hold UTF-8 JSON.
const fmd = read('fmd');
const decipher = createDecipheriv(
  'aes-128-cbc',
  Buffer.from('81e06e41a93f3848', 'ascii'),
  fmd.subarray(0, 16)
);
const texts = {
  fmd: Buffer.concat([decipher.update(fmd.subarray(16)), decipher.final()]).toString(
    'utf-8'
  ),
  gplt: gunzipSync(read('gplt')).toString('utf-8'),
  csv: read('csv').toString('utf-8'),
};
for (const [ext, text] of Object.entries(texts)) {
  check(text.includes('★ Engine Fire In Flight'), `${ext}: ★ before a memory checklist`);
  check(
    text.includes('★ Engine Failure During Takeoff Roll Before Rotation #'),
    `${ext}: ★ before a memory checklist with a checkout mark`
  );
  check(!text.includes('★ Electrical Fire'), `${ext}: no mark on another checklist`);
}

// .ace is Latin-1.
const ace = read('ace').toString('latin1');
check(ace.includes('* Engine Fire In Flight'), 'ace: * before a memory checklist');
check(
  ace.includes('* before a title marks a memory checklist'),
  'ace: the ★ in a note is *'
);
check(!ace.includes('* Electrical Fire'), 'ace: no mark on another checklist');
check(!read('ace').includes('★'), 'ace: no ★ anywhere');

process.exit(failed ? 1 : 0);
