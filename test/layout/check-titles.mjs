// check-titles.mjs <efis-editor dir> <titles.4col.pdf>: checks where the
// 4-column PDF puts the titles of titles.json. A checklist's last title
// (COMPLETE), at a column's foot, stays in its column under the item before
// it; a title with items after it, at a column's foot, moves to the next
// column, over its items.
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
const texts = new Map();
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  for (const item of (await page.getTextContent()).items) {
    if (!item.str.trim()) continue;
    // x from the left, y from the top: a column is one x, and y grows down it.
    const [x, y] = [item.transform[4], page.view[3] - item.transform[5]];
    texts.set(item.str, { page: p, x: Math.round(x), y });
  }
}

let failed = false;
const at = (str) => {
  const t = texts.get(str);
  if (!t) {
    console.log(`::error::"${str}" isn't in ${pdfFile}`);
    process.exit(1);
  }
  return t;
};
const where = (t) => `page ${t.page}, x ${t.x}, y ${Math.round(t.y)}`;
const sameColumn = (a, b) => a.page === b.page && a.x === b.x;
const check = (ok, what, ...strs) => {
  if (!ok) {
    failed = true;
    console.log(`::error::${what}: ` + strs.map((s) => `"${s}" at ${where(at(s))}`).join('; '));
  } else {
    console.log(`ok: ${what}`);
  }
};

const complete = at('COMPLETE');
const beforeComplete = at('Before complete');
check(
  sameColumn(complete, beforeComplete) && complete.y > beforeComplete.y,
  'a checklist\'s last title stays at the foot of its column',
  'Before complete',
  'COMPLETE'
);

const section = at('SECTION');
const beforeSection = at('Before section');
const afterSection = at('After section');
check(
  !sameColumn(section, beforeSection),
  'a title with items after it moves to the next column',
  'Before section',
  'SECTION'
);
check(
  sameColumn(section, afterSection) && section.y < afterSection.y,
  'a title that moves stays over its items',
  'SECTION',
  'After section'
);
process.exit(failed ? 1 : 0);
