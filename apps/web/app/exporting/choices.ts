import type { ExportTarget, Paper, PictureScale } from '@zukumi/engine/export';
import type { Id, Rect } from '@zukumi/model';

export const formats = ['pdf', 'png', 'svg', 'csv'] as const;
export type Format = (typeof formats)[number];

export const papers = ['a4', 'a3', 'letter'] as const satisfies readonly Paper[];

/** The same choices lead to a file or to paper. */
export type ExportPurpose = 'save' | 'print';

/** What goes into the file. */
export const parts = ['board', 'selection', 'frames', 'area'] as const;
export type Part = (typeof parts)[number];

export interface Contents {
  readonly selection: readonly Id[];
  /** In the order that people have given them. */
  readonly frames: readonly Id[];
}

export interface Look {
  readonly scale: PictureScale;
  readonly scheme: 'light' | 'dark';
  readonly background: boolean;
  readonly notePaper: 'flat' | 'raised';
}

/** What the person means by opening the export. A key means the same as the last time. */
export type ExportStart = 'selection' | 'board' | 'last';

export function partsFor({ selection, frames }: Contents): Part[] {
  const isPossible = { board: true, selection: selection.length > 0, frames: frames.length > 0 };
  return parts.filter((part) => part === 'area' || isPossible[part]);
}

/**
 * Whoever asks for the selection gets it. Otherwise the board counts, even if something happens to be
 * selected, and a document has one page for each frame.
 */
export function usualPart(
  format: Format,
  contents: Contents,
  start: ExportStart,
  last: Part | null,
): Part {
  const possible = partsFor(contents);
  if (start === 'last' && last !== null && possible.includes(last)) return last;
  if (start !== 'board' && possible.includes('selection')) return 'selection';
  return format === 'pdf' && possible.includes('frames') ? 'frames' : 'board';
}

export interface Chosen {
  readonly part: Part;
  /** In any order. */
  readonly frames: readonly Id[];
  /** Null until somebody has drawn it. */
  readonly area: Rect | null;
}

/** One target for each picture or page, frames in the order that people have given them. */
export function targetsOf({ part, frames, area }: Chosen, contents: Contents): ExportTarget[] {
  switch (part) {
    case 'board':
      return [{ type: 'board' }];
    case 'selection':
      return [{ type: 'selection', objects: contents.selection }];
    case 'frames':
      return contents.frames
        .filter((id) => frames.includes(id))
        .map((frame) => ({ type: 'frame', frame }));
    case 'area':
      return area === null ? [] : [{ type: 'area', area }];
  }
}

/** Only a document has pages and only a table has rows, every other file shows one drawing. */
export function filesOf<T extends { readonly title: string | null }>(
  format: Format,
  drawings: readonly T[],
): { readonly title: string | null; readonly drawings: readonly T[] }[] {
  const [first, second] = drawings;
  if (first === undefined) return [];
  if (format === 'png' || format === 'svg') {
    return drawings.map((drawing) => ({ title: drawing.title, drawings: [drawing] }));
  }
  return [{ title: second === undefined ? first.title : null, drawings }];
}

/** Characters that some system does not allow in the name of a file. */
const FORBIDDEN = /[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu;
const LONGEST_NAME = 100;

export function fileNameOf(name: string, format: Format): string {
  const allowed = name.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ');
  // Some systems hide names with a point in front, and others drop one at the end.
  const plain = allowed
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, LONGEST_NAME)
    .trim();
  return `${plain === '' ? 'board' : plain}.${format}`;
}
