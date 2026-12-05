import { ChecklistFile } from '../efis-editor/gen/ts/checklist';
import { FormatId } from '../efis-editor/src/model/formats/format-id';
import { MEMORY_MARK } from './marks';
import { normalizeTitle } from './sidecar';

// The formats for avionics take `*` for the mark: Garmin's .ace holds only
// Latin-1 (Western European) characters, and the other units are taken to
// show no more.
const ASCII_MARK_FORMATS: string[] = [
  FormatId.ACE,
  FormatId.AFD,
  FormatId.DYNON,
  FormatId.DYNON31,
  FormatId.DYNON40,
  FormatId.GRT,
];

// The mark a format puts before a memory checklist's title: ★, or * where
// the format can't hold it.
export function memoryMark(format: string): string {
  return ASCII_MARK_FORMATS.includes(format) ? '*' : MEMORY_MARK;
}

// Every string in a value, mapped: the value is a copy.
function mapStrings<T>(value: T, map: (str: string) => string): T {
  if (typeof value === 'string') {
    return map(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((element) => mapStrings(element, map)) as T;
  }
  if (typeof value === 'object' && value !== null && value.constructor === Object) {
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, mapStrings(field, map)])
    ) as T;
  }
  return value;
}

// The checklist file as a format writes it: the mark before the title of each
// memory checklist (the sidecar's `memory`). A format that takes `*` has every
// ★ in its text made `*` too, so a note that explains the mark still matches.
export function markMemory(
  file: ChecklistFile,
  memory: string[],
  format: string
): ChecklistFile {
  const mark = memoryMark(format);
  const marked: ChecklistFile = {
    ...file,
    groups: file.groups.map((group) => ({
      ...group,
      checklists: group.checklists.map((checklist) =>
        memory.includes(normalizeTitle(checklist.title))
          ? { ...checklist, title: `${mark} ${checklist.title}` }
          : checklist
      ),
    })),
  };
  return mark === MEMORY_MARK
    ? marked
    : mapStrings(marked, (str) => str.replaceAll(MEMORY_MARK, mark));
}
