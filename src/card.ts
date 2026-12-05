import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import {
  ChecklistFile,
  ChecklistItem,
  ChecklistItem_Type,
} from '../efis-editor/gen/ts/checklist';

// A card is a half-letter page generated from a full checklist: its sidecar's
// `cards` key names each card, says which of the full checklist's items each
// section keeps, with short text where the card words them differently, and
// where each section goes on the page.

export const CARD_COLORS = {
  blue: '#1f4e9c',
  green: '#2e7d32',
  orange: '#c26a00',
  red: '#b3261e',
  purple: '#6a3d9a',
  yellow: '#c9a100',
} as const;
export type CardColor = keyof typeof CARD_COLORS;

// The number of columns on each page, when the card balances its sections
// across them: four on the front and three on the back, as make-card.js had.
export const CARD_COLUMNS = { front: 4, back: 3 } as const;
export type CardSide = keyof typeof CARD_COLUMNS;

// The words a response keeps in capitals when the card prints it in title
// case. A card's `acronyms` adds to them.
export const CARD_ACRONYMS = [
  'ADI', 'ADS-B', 'ALT', 'AP', 'ASAP', 'ATC', 'ATIS', 'CDI', 'CHT', 'COM',
  'EGT', 'EIS', 'ELT', 'FPI', 'GPS', 'HSI', 'IFR', 'KIAS', 'NAV', 'PFT', 'QT',
  'RPM', 'VFR',
];
// The words a response keeps in lower case, after its first.
const SMALL_WORDS = ['a', 'and', 'as', 'at', 'for', 'of', 'on', 'or', 'the', 'to', 'vs'];

// A section as the sidecar gives it: the checklist its lines come from, and
// the lines it keeps. With no lines, it keeps every item of `from`, as it is.
export interface CardSectionSpec {
  from?: string;
  color?: CardColor;
  lines?: string[];
}

export interface CardPage {
  title: string;
  subtitle: string;
  // The section titles in each column. Without them, the page takes the
  // sections the card places nowhere else, balanced across its columns.
  columns?: string[][];
}

export interface CardFront extends CardPage {
  speeds: string;
  // The band's height, in points, or undefined to size it to fit.
  bandHeight?: number;
  boxes: string[];
}

export interface CardBack extends CardPage {
  data: string;
}

// A card as the sidecar gives it.
export interface CardSpec {
  front: CardFront;
  back: CardBack;
  acronyms: string[];
  sections: Record<string, CardSectionSpec>;
}

// A line of the generated card.
export interface CardLine {
  line: string;
  // `<checklist>|<item>` or `<checklist>|<item>~<n>` in the full checklist,
  // several joined by ' + ' for a line that cites more than one, or null for
  // a line with no source.
  from: string | null;
  memory: boolean;
}

export interface CardSection {
  color?: CardColor;
  // The section's items, as the card prints them, and a line for each but
  // its title items.
  items: ChecklistItem[];
  lines: CardLine[];
}

// A generated card's layout: where each section goes, and its lines.
export interface CardLayout {
  front: CardFront;
  back: CardBack;
  // The sections of a page with no `columns`, in order, for the renderer to
  // balance across the page's columns once it has measured them.
  flow: Partial<Record<CardSide, string[]>>;
  sections: Record<string, CardSection>;
}

// A card of a full checklist, as the card format takes it: the sidecar's
// spec for it, by its name.
export interface CardSource {
  name: string;
  spec: CardSpec;
  sidecarFile: string;
  checklistPath: string;
}

// A generated card, ready to render.
export interface CardBuild {
  name: string;
  layout: CardLayout;
  sidecarFile: string;
  // The full checklist's last change, from git: its date, and its number of
  // commits, which the card prints as its revision.
  sourceDate: string;
  sourceRev: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

class SpecReader {
  constructor(private readonly file: string) {}

  fail(where: string, message: string): never {
    throw new Error(`${this.file}: ${where} ${message}`);
  }

  object(where: string, value: unknown, required: string[], optional: string[]) {
    if (!isObject(value)) {
      this.fail(where, 'must be an object');
    }
    for (const key of Object.keys(value)) {
      if (!required.includes(key) && !optional.includes(key)) {
        this.fail(
          `${where}.${key}`,
          `is not a known key (expected: ${[...required, ...optional].join(', ')})`
        );
      }
    }
    for (const key of required) {
      if (value[key] === undefined) {
        this.fail(`${where}.${key}`, 'is missing');
      }
    }
    return value;
  }

  string(where: string, value: unknown): string {
    if (typeof value !== 'string') {
      this.fail(where, 'must be a string');
    }
    return value;
  }

  optionalString(where: string, value: unknown): string {
    return value === undefined ? '' : this.string(where, value);
  }

  strings(where: string, value: unknown, what: string): string[] {
    if (!Array.isArray(value)) {
      this.fail(where, `must be a list of ${what}`);
    }
    return value.map((entry, i) => this.string(`${where}[${i}]`, entry));
  }

  columns(where: string, value: unknown): string[][] {
    if (!Array.isArray(value) || value.length === 0) {
      this.fail(where, 'must be a list of columns, each a list of titles');
    }
    return value.map((column, i) => this.strings(`${where}[${i}]`, column, 'section titles'));
  }

  page(where: string, value: Record<string, unknown>): CardPage {
    return {
      title: this.string(`${where}.title`, value['title']),
      subtitle: this.optionalString(`${where}.subtitle`, value['subtitle']),
      columns:
        value['columns'] === undefined
          ? undefined
          : this.columns(`${where}.columns`, value['columns']),
    };
  }

  section(where: string, value: unknown): CardSectionSpec {
    const fields = this.object(where, value, [], ['from', 'color', 'lines']);
    const color = fields['color'];
    if (color !== undefined && !(String(color) in CARD_COLORS)) {
      this.fail(
        `${where}.color`,
        `is ${JSON.stringify(color)} (expected: ${Object.keys(CARD_COLORS).join(', ')})`
      );
    }
    if (fields['from'] === undefined && fields['lines'] === undefined) {
      this.fail(where, 'needs `from`, `lines`, or both');
    }
    return {
      from: fields['from'] === undefined ? undefined : this.string(`${where}.from`, fields['from']),
      color: color as CardColor | undefined,
      lines:
        fields['lines'] === undefined
          ? undefined
          : this.strings(`${where}.lines`, fields['lines'], 'lines'),
    };
  }

  card(where: string, value: unknown): CardSpec {
    const card = this.object(where, value, ['front', 'back', 'sections'], ['acronyms']);
    const front = this.object(
      `${where}.front`,
      card['front'],
      ['title', 'speeds'],
      ['subtitle', 'columns', 'bandHeight', 'boxes']
    );
    const back = this.object(
      `${where}.back`,
      card['back'],
      ['title', 'data'],
      ['subtitle', 'columns']
    );
    const bandHeight = front['bandHeight'];
    if (bandHeight !== undefined && (typeof bandHeight !== 'number' || bandHeight <= 0)) {
      this.fail(`${where}.front.bandHeight`, 'must be a number of points');
    }
    const sections = card['sections'];
    if (!isObject(sections)) {
      this.fail(`${where}.sections`, 'must be an object');
    }
    return {
      front: {
        ...this.page(`${where}.front`, front),
        speeds: this.string(`${where}.front.speeds`, front['speeds']),
        bandHeight,
        boxes:
          front['boxes'] === undefined
            ? []
            : this.strings(`${where}.front.boxes`, front['boxes'], 'section titles'),
      },
      back: {
        ...this.page(`${where}.back`, back),
        data: this.string(`${where}.back.data`, back['data']),
      },
      acronyms:
        card['acronyms'] === undefined
          ? []
          : this.strings(`${where}.acronyms`, card['acronyms'], 'words'),
      sections: Object.fromEntries(
        Object.entries(sections).map(([title, section]) => [
          title,
          this.section(`${where}.sections["${title}"]`, section),
        ])
      ),
    };
  }
}

// Checks the `cards` key of a sidecar: each card's name, and its spec.
export function parseCards(file: string, value: unknown): Record<string, CardSpec> {
  const reader: SpecReader = new SpecReader(file);
  if (!isObject(value) || Object.keys(value).length === 0) {
    reader.fail('cards', 'must be an object, each key a card\'s name');
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, card]) => {
      if (!/^[\w.-]+$/.test(name)) {
        reader.fail(`cards["${name}"]`, 'is not a file name (letters, digits, ".", "-" and "_")');
      }
      return [name, reader.card(`cards["${name}"]`, card)];
    })
  );
}

// A line as the card prints it: `Prompt – Response`, or the prompt alone.
export function cardLineText(item: ChecklistItem): string {
  return item.prompt + (item.expectation ? ' – ' + item.expectation : '');
}

// The items a section prints as lines. In the speeds band, a title item is a
// heading over the lines after it.
export function cardLineItems(items: ChecklistItem[]): ChecklistItem[] {
  return items.filter((item) => item.type !== ChecklistItem_Type.ITEM_TITLE);
}

// A card line as an item: challenge/response at its first ' – '. The speeds
// band and the data strip are plain text.
function cardItem(text: string, plain: boolean): ChecklistItem {
  const at = text.indexOf(' – ');
  if (plain) {
    return ChecklistItem.create({ prompt: text, type: ChecklistItem_Type.ITEM_PLAINTEXT });
  }
  if (at < 0) {
    return ChecklistItem.create({ prompt: text, type: ChecklistItem_Type.ITEM_CHALLENGE });
  }
  return ChecklistItem.create({
    prompt: text.slice(0, at),
    expectation: text.slice(at + 3),
    type: ChecklistItem_Type.ITEM_CHALLENGE_RESPONSE,
  });
}

// A response in title case, as the card prints it: `IDLE CUTOFF` becomes
// `Idle Cutoff`. Small words after the first stay lower case, and acronyms
// stay as they are.
export function titleCase(text: string, acronyms: Set<string>): string {
  return text.replace(/[^\s,()/]+/g, (word, at: number) => {
    if (!/^[A-Za-z]/.test(word) || acronyms.has(word)) {
      // A decade keeps its lower-case s: 1400S is 1400s.
      return word.replace(/^(\d+)S$/, '$1s');
    }
    const lower = word.toLowerCase();
    if (at > 0 && SMALL_WORDS.includes(lower)) {
      return lower;
    }
    return lower[0].toUpperCase() + lower.slice(1);
  });
}

// Titles may carry a checkout mark (' #') and memory-checklist asterisks
// ('*** Title ***') or mark ('★ Title'); prompts may start with '# '.
const stripTitle = (title: string) =>
  title.replace(/\s+#$/, '').replace(/^(?:\*{3}|★)\s*/, '').replace(/\s*\*{3}$/, '');
const stripPrompt = (prompt: string) => prompt.replace(/^# /, '');

interface Source {
  title: string;
  items: ChecklistItem[];
}

// A checklist of the full checklist, by its title or the start of it.
function findSource(sources: Map<string, Source>, title: string): Source | undefined {
  return (
    sources.get(title) ??
    [...sources.values()].find((source) => source.title.startsWith(title))
  );
}

// An item a card line cites, and its `from`.
interface Cited {
  item: ChecklistItem;
  prompt: string;
  from: string;
}

// The item a ref names: `<item>`, in the section's `from`, or
// `<checklist>|<item>`, either with `~<n>` for its nth occurrence. Or what's
// wrong with the ref.
function citeItem(
  ref: string,
  sources: Map<string, Source>,
  fromSource: Source | undefined
): Cited | string {
  const [, list, prompt, nth] = ref.match(/^(?:(.*?)\|)?(.*?)(?:~(\d+))?$/)!;
  if (list === undefined && !fromSource) {
    return `names no checklist: give the section a \`from\`, or write "<checklist>|<item>"`;
  }
  const source = list === undefined ? fromSource : findSource(sources, list);
  if (!source) {
    return `no checklist "${list}" in the full checklist`;
  }
  const n = nth ? +nth : 1;
  const hits = source.items.filter(
    (item) => item.type !== ChecklistItem_Type.ITEM_TITLE && stripPrompt(item.prompt) === prompt
  );
  if (hits.length < n) {
    return `no item "${prompt}"` + (n > 1 ? ` (occurrence ${n})` : '') + ` in "${source.title}"`;
  }
  return { item: hits[n - 1], prompt, from: `${source.title}|${prompt}` + (nth ? `~${nth}` : '') };
}

// The items a line cites: one, or several joined by ' + '. A prompt may hold
// ' + ' itself, so each item is the longest run of the parts that names one.
function citeItems(
  ref: string,
  sources: Map<string, Source>,
  fromSource: Source | undefined
): (Cited | string)[] {
  const parts = ref.split(' + ');
  const cited: (Cited | string)[] = [];
  for (let i = 0; i < parts.length; ) {
    let end = parts.length;
    let cite = citeItem(parts.slice(i, end).join(' + '), sources, fromSource);
    while (typeof cite === 'string' && end > i + 1) {
      end--;
      cite = citeItem(parts.slice(i, end).join(' + '), sources, fromSource);
    }
    cited.push(cite);
    i = end;
  }
  return cited;
}

// Generates a card's layout from the full checklist, or pushes every problem
// found.
function generateLayout(
  name: string,
  spec: CardSpec,
  full: ChecklistFile,
  problems: string[]
): CardLayout {
  const where = `cards["${name}"]`;
  const acronyms = new Set([...CARD_ACRONYMS, ...spec.acronyms]);
  const sources = new Map<string, Source>();
  for (const group of full.groups) {
    for (const checklist of group.checklists) {
      const title = stripTitle(checklist.title);
      if (!sources.has(title)) {
        sources.set(title, { title, items: checklist.items });
      }
    }
  }

  // Every section is on the card once, and every title on the card names one.
  const inColumns = (side: CardSide) =>
    (spec[side].columns ?? []).flatMap((column, i) =>
      column.map((title): [string, string] => [`${side}.columns[${i}]`, title])
    );
  const placed: [string, string][] = [
    ...inColumns('front'),
    ['front.speeds', spec.front.speeds],
    ...spec.front.boxes.map((title): [string, string] => ['front.boxes', title]),
    ...inColumns('back'),
    ['back.data', spec.back.data],
  ];
  // A page with no `columns` takes every section placed nowhere else, in the
  // sidecar's order. One page has to say which sections are on it.
  const flow: Partial<Record<CardSide, string[]>> = {};
  const unplaced = Object.keys(spec.sections).filter(
    (title) => !placed.some(([, placedTitle]) => placedTitle === title)
  );
  if (!spec.front.columns && !spec.back.columns) {
    problems.push(
      `${where}: neither the front nor the back has \`columns\`: give one page its columns, and the other takes the rest`
    );
  }
  const side: CardSide | undefined = !spec.front.columns
    ? 'front'
    : !spec.back.columns
      ? 'back'
      : undefined;
  if (side) {
    flow[side] = unplaced;
    placed.push(...unplaced.map((title): [string, string] => [`${side}.columns`, title]));
  }
  const order: string[] = [];
  for (const [at, title] of placed) {
    if (order.includes(title)) {
      problems.push(`${where}.${at}: "${title}" is on the card twice`);
    } else if (!spec.sections[title]) {
      problems.push(`${where}.${at}: "${title}" names no section in ${where}.sections`);
    } else {
      order.push(title);
    }
  }
  for (const title of Object.keys(spec.sections)) {
    if (!placed.some(([, placedTitle]) => placedTitle === title)) {
      problems.push(`${where}.sections["${title}"] is not placed on the card`);
    }
  }

  const sections: Record<string, CardSection> = {};
  for (const title of order) {
    const section = spec.sections[title];
    const at = `${where}.sections["${title}"]`;
    const plain = title === spec.front.speeds || title === spec.back.data;
    const fromSource = section.from ? findSource(sources, section.from) : undefined;
    if (section.from && !fromSource) {
      problems.push(`${at}.from: no checklist "${section.from}" in the full checklist`);
      continue;
    }
    const items: ChecklistItem[] = [];
    const lines: CardLine[] = [];

    if (!section.lines) {
      // Every item of its checklist, as the full checklist has it.
      const seen = new Map<string, number>();
      for (const item of fromSource!.items) {
        if (item.type === ChecklistItem_Type.ITEM_TITLE) {
          if (title !== spec.front.speeds) {
            problems.push(
              `${at}: "${fromSource!.title}" has a title item, "${item.prompt}": only the speeds band has headings`
            );
          }
          items.push(ChecklistItem.create({ prompt: item.prompt, type: ChecklistItem_Type.ITEM_TITLE }));
          continue;
        }
        // The speeds band and the data strip keep plain text alone, as
        // make-card.js did.
        if (
          item.type === ChecklistItem_Type.ITEM_SPACE ||
          (plain && item.type !== ChecklistItem_Type.ITEM_PLAINTEXT)
        ) {
          continue;
        }
        const prompt = stripPrompt(item.prompt);
        const n = (seen.get(prompt) ?? 0) + 1;
        seen.set(prompt, n);
        const text = plain
          ? item.prompt
          : prompt + (item.expectation ? ' – ' + titleCase(item.expectation, acronyms) : '');
        items.push(cardItem(text, plain));
        lines.push({
          line: text,
          from: `${fromSource!.title}|${prompt}` + (n > 1 ? `~${n}` : ''),
          memory: false,
        });
      }
    } else {
      section.lines.forEach((entry, i) => {
        const lineAt = `${at}.lines[${i}] "${entry}"`;
        const memory = entry.startsWith('*');
        const spec = memory ? entry.slice(1) : entry;
        if (spec.startsWith('!')) {
          // A line with no source in the full checklist.
          items.push(cardItem(spec.slice(1), plain));
          lines.push({ line: spec.slice(1), from: null, memory });
          return;
        }
        const arrow = spec.indexOf(' => ');
        const ref = arrow < 0 ? spec : spec.slice(0, arrow);
        const short = arrow < 0 ? undefined : spec.slice(arrow + 4);
        const cited = citeItems(ref, sources, fromSource);
        const found = cited.filter((cite): cite is Cited => typeof cite !== 'string');
        if (found.length < cited.length) {
          for (const cite of cited) {
            if (typeof cite === 'string') {
              problems.push(`${lineAt}: ${cite}`);
            }
          }
          return;
        }
        if (found.length > 1 && short === undefined) {
          problems.push(`${lineAt}: cites ${found.length} items: give the line its text, after " => "`);
          return;
        }
        let text: string;
        if (short === undefined) {
          const { item, prompt } = found[0];
          text = plain
            ? item.prompt
            : prompt + (item.expectation ? ' – ' + titleCase(item.expectation, acronyms) : '');
        } else {
          // Short text says no more than its items: every number on it is in
          // one of them.
          text = short;
          const texts = found.map(({ item }) =>
            (item.prompt + ' ' + item.expectation).replace(/,/g, '')
          );
          for (const number of short.match(/\d+(?:\.\d+)?/g) ?? []) {
            if (!texts.some((source) => source.includes(number))) {
              const quoted = found.map(({ item }) => `"${cardLineText(item)}"`);
              problems.push(
                `${lineAt}: ${number} is not in ` +
                  (found.length > 1 ? `any of its sources, ${quoted.join(', ')}` : `its source, ${quoted[0]}`)
              );
            }
          }
        }
        items.push(cardItem(text, plain));
        lines.push({ line: text, from: found.map(({ from }) => from).join(' + '), memory });
      });
    }
    sections[title] = { color: section.color, items, lines };
  }
  return { front: spec.front, back: spec.back, flow, sections };
}

// Splits sections of the given heights, in order, into n columns, as even as
// whole sections allow: the tallest column as short as it can be, and, of the
// splits that give it, the one whose heights are closest to each other (the
// least sum of their squares). A tie leaves the later columns shorter. Returns
// each column's number of sections.
export function balanceColumns(heights: number[], n: number): number[] {
  const k = heights.length;
  const at = [0];
  heights.forEach((h, i) => at.push(at[i] + h));
  // The splits of the first i sections into c columns: with the given cost of
  // each column's height, the least total cost, and where the last column
  // starts.
  const split = (cost: (height: number) => number, total: (a: number, b: number) => number) => {
    const best = [Array.from({ length: k + 1 }, (_, i) => (i === 0 ? 0 : Infinity))];
    const from: number[][] = [[]];
    for (let c = 1; c <= n; c++) {
      best.push([]);
      from.push([]);
      for (let i = 0; i <= k; i++) {
        best[c][i] = Infinity;
        for (let j = i; j >= 0; j--) {
          const value = total(best[c - 1][j], cost(at[i] - at[j]));
          if (value < best[c][i]) {
            best[c][i] = value;
            from[c][i] = j;
          }
        }
      }
    }
    return { best, from };
  };
  const tallest = split((h) => h, Math.max).best[n][k];
  const { from } = split((h) => (h <= tallest + 1e-6 ? h * h : Infinity), (a, b) => a + b);
  const counts: number[] = [];
  for (let c = n, i = k; c > 0; c--) {
    counts.unshift(i - from[c][i]);
    i = from[c][i];
  }
  return counts;
}

// Generates a card from the full checklist. Throws, naming the sidecar, with
// every problem found.
export function generateCard(card: CardSource, full: ChecklistFile): CardBuild {
  const problems: string[] = [];
  const layout = generateLayout(card.name, card.spec, full, problems);
  if (problems.length > 0) {
    throw new Error(
      `${card.sidecarFile}: ${problems.length} problem(s) with the card:\n  ` +
        problems.join('\n  ')
    );
  }
  return {
    name: card.name,
    layout,
    sidecarFile: card.sidecarFile,
    ...provenance(card.checklistPath),
  };
}

// The full checklist's last change, from git, or its file's date outside git.
function provenance(sourcePath: string) {
  const git = (args: string[]) => {
    try {
      return execFileSync('git', [...args, '--', path.resolve(sourcePath)], {
        cwd: path.dirname(path.resolve(sourcePath)),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return '';
    }
  };
  return {
    sourceDate:
      git(['log', '-1', '--format=%cs']) ||
      fs.statSync(sourcePath).mtime.toISOString().slice(0, 10),
    sourceRev: git(['rev-list', '--count', 'HEAD']),
  };
}
