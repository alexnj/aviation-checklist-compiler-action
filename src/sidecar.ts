import * as fs from 'fs';
import * as path from 'path';
import { ChecklistFile } from '../efis-editor/gen/ts/checklist';
import { CardSpec, parseCards } from './card';

// A sidecar holds a checklist file's layout, which the efis-editor spec has no
// field for: `<name>.sidecar.json`, next to `<name>.json`.
export const SIDECAR_SUFFIX = '.sidecar.json';

export const BLOCK_STYLES = ['table'] as const;
export type BlockStyle = (typeof BLOCK_STYLES)[number];

export interface BlockLayout {
  style: BlockStyle;
}

// Checklist title prefix -> its layout.
export type BlockLayouts = Record<string, BlockLayout>;

// The image types the 4-column PDF can draw (pdfkit's).
export const LOGO_EXTENSIONS = ['.png', '.jpg', '.jpeg'];

export interface Sidecar {
  '4col'?: {
    blocks?: BlockLayouts;
    // An image for the header, left of the title: a path from the sidecar's
    // folder, which readSidecar resolves.
    logo?: string;
  };
  // The cards generated from this checklist, by name.
  cards?: Record<string, CardSpec>;
  // The memory checklists, by title: each format marks them (memory.ts).
  memory?: string[];
}

export function sidecarPathFor(checklistPath: string): string {
  return checklistPath.replace(/\.json$/, SIDECAR_SUFFIX);
}

export function isSidecar(filePath: string): boolean {
  return filePath.endsWith(SIDECAR_SUFFIX);
}

export function checklistPathFor(sidecarPath: string): string {
  return sidecarPath.slice(0, -SIDECAR_SUFFIX.length) + '.json';
}

// Titles may carry a checkout mark (' #') and memory-checklist asterisks
// ('*** Title ***'), as aviation-checklists-fp's cards/make-card.js reads them,
// or a memory mark before them ('★ Title').
export function normalizeTitle(title: string): string {
  return title
    .replace(/\s+#$/, '')
    .replace(/^(?:\*{3}|★)\s*/, '')
    .replace(/\s*\*{3}$/, '');
}

// The layout for a checklist title: the longest prefix that matches it.
export function blockFor(
  blocks: BlockLayouts | undefined,
  title: string
): BlockLayout | undefined {
  if (!blocks) {
    return undefined;
  }
  const normalized = normalizeTitle(title);
  const prefix = Object.keys(blocks)
    .filter((p) => normalized.startsWith(p))
    .sort((a, b) => b.length - a.length)[0];
  return prefix === undefined ? undefined : blocks[prefix];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkKeys(
  file: string,
  where: string,
  value: unknown,
  allowed: string[]
): Record<string, unknown> {
  if (!isObject(value)) {
    throw new Error(`${file}: ${where || 'the sidecar'} must be an object`);
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      const path = where ? `${where}.${key}` : key;
      throw new Error(
        `${file}: unknown key "${path}" (expected: ${allowed.join(', ')})`
      );
    }
  }
  return value;
}

// Parses and checks a sidecar's text. Throws, naming the file and the key, on
// anything it doesn't know, so a typo fails the build instead of being ignored.
export function parseSidecar(file: string, text: string): Sidecar {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${file}: not valid JSON: ${message}`);
  }
  const root = checkKeys(file, '', json, ['4col', 'cards', 'memory']);
  const sidecar: Sidecar = {};
  if (root['cards'] !== undefined) {
    sidecar.cards = parseCards(file, root['cards']);
  }
  const memory = root['memory'];
  if (memory !== undefined) {
    if (
      !Array.isArray(memory) ||
      !memory.every((title) => typeof title === 'string' && title.trim() !== '')
    ) {
      throw new Error(
        `${file}: memory is ${JSON.stringify(memory)} (expected: a list of checklist titles)`
      );
    }
    sidecar.memory = memory;
  }
  if (root['4col'] === undefined) {
    return sidecar;
  }
  const fourCol = checkKeys(file, '4col', root['4col'], ['blocks', 'logo']);
  const fourColLayout: NonNullable<Sidecar['4col']> = {};
  const logo = fourCol['logo'];
  if (logo !== undefined) {
    if (
      typeof logo !== 'string' ||
      !LOGO_EXTENSIONS.includes(path.extname(logo).toLowerCase())
    ) {
      throw new Error(
        `${file}: 4col.logo is ${JSON.stringify(logo)} ` +
          `(expected: a path to a ${LOGO_EXTENSIONS.join(', ')} file)`
      );
    }
    fourColLayout.logo = logo;
  }
  if (fourCol['blocks'] === undefined) {
    return { ...sidecar, '4col': fourColLayout };
  }
  const blocks = fourCol['blocks'];
  if (!isObject(blocks)) {
    throw new Error(`${file}: 4col.blocks must be an object`);
  }
  const layouts: BlockLayouts = {};
  for (const [prefix, layout] of Object.entries(blocks)) {
    const where = `4col.blocks["${prefix}"]`;
    if (prefix.trim() === '') {
      throw new Error(`${file}: ${where}: a block needs a title prefix`);
    }
    const fields = checkKeys(file, where, layout, ['style']);
    const style = fields['style'];
    if (!BLOCK_STYLES.includes(style as BlockStyle)) {
      throw new Error(
        `${file}: ${where}.style is ${JSON.stringify(style)} ` +
          `(expected: ${BLOCK_STYLES.join(', ')})`
      );
    }
    layouts[prefix] = { style: style as BlockStyle };
  }
  return { ...sidecar, '4col': { ...fourColLayout, blocks: layouts } };
}

// Reads a checklist's sidecar, if it has one, and checks that each block and
// each memory checklist names a checklist in the file, so a renamed checklist
// doesn't pass unnoticed, and that its logo is there.
export function readSidecar(
  checklistPath: string,
  checklistFile: ChecklistFile
): Sidecar | undefined {
  const file = sidecarPathFor(checklistPath);
  if (!fs.existsSync(file)) {
    return undefined;
  }
  const sidecar = parseSidecar(file, fs.readFileSync(file, 'utf-8'));
  const logo = sidecar['4col']?.logo;
  if (logo !== undefined) {
    const logoFile = path.join(path.dirname(file), logo);
    if (!fs.existsSync(logoFile)) {
      throw new Error(`${file}: 4col.logo: no file at ${logoFile}`);
    }
    sidecar['4col'] = { ...sidecar['4col'], logo: logoFile };
  }
  const titles = checklistFile.groups.flatMap((group) =>
    group.checklists.map((checklist) => normalizeTitle(checklist.title))
  );
  for (const prefix of Object.keys(sidecar['4col']?.blocks ?? {})) {
    if (!titles.some((title) => title.startsWith(prefix))) {
      throw new Error(
        `${file}: 4col.blocks["${prefix}"] names no checklist in ${checklistPath}`
      );
    }
  }
  (sidecar.memory ?? []).forEach((title, i) => {
    if (!titles.includes(title)) {
      throw new Error(
        `${file}: memory[${i}], "${title}", names no checklist in ${checklistPath} ` +
          `(expected: a checklist's whole title, without a trailing " #")`
      );
    }
    if (sidecar.memory!.indexOf(title) !== i) {
      throw new Error(`${file}: memory[${i}], "${title}", is in the list twice`);
    }
  });
  return sidecar;
}
