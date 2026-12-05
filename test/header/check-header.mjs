// check-header.mjs <efis-editor dir> <header.4col.pdf>: checks the header of
// header.json's 4-column PDF. The copyright is printed in the header, over the
// first checklist; the note that repeats it is left out of the checklist, and
// another note stays; the sidecar's logo is drawn on page 1.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const [efisEditor, pdfFile] = process.argv.slice(2);
const require = createRequire(path.resolve(efisEditor, 'package.json'));
const pdfjs = await import(
  pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'))
);

const doc = await pdfjs.getDocument({
  data: new Uint8Array(fs.readFileSync(pdfFile)),
  verbosity: 0,
}).promise;
const page = await doc.getPage(1);
const texts = new Map();
for (const item of (await page.getTextContent()).items) {
  if (!item.str.trim()) continue;
  // y from the top: it grows down the page.
  texts.set(item.str, page.view[3] - item.transform[5]);
}

let failed = false;
const check = (ok, what) => {
  if (!ok) {
    console.log(`::error::${pdfFile}: ${what}`);
    failed = true;
  } else {
    console.log(`ok: ${what}`);
  }
};

const copyright = texts.get('(c) Test Club');
const title = texts.get('PREFLIGHT');
check(copyright !== undefined, 'the copyright is printed');
check(
  copyright !== undefined && title !== undefined && copyright < title,
  'the copyright is in the header, over the first checklist'
);
check(
  ![...texts.keys()].some((str) => str.includes('Rev 3')),
  'the note that repeats the copyright is left out'
);
check(
  [...texts.keys()].some((str) => str.includes('Keep this note.')),
  'another note stays'
);
const ops = await page.getOperatorList();
check(
  ops.fnArray.includes(pdfjs.OPS.paintImageXObject),
  "the sidecar's logo is drawn"
);
process.exit(failed ? 1 : 0);
