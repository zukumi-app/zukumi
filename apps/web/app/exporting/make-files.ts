import type { ExportTarget } from '@zukumi/engine/export';
import { tableCells, toCsv, type DocumentView, type ObjectOf } from '@zukumi/model';
import { saveFile } from '../api/save-file';
import type { OpenedExport } from './board-export';
import { fileNameOf, filesOf, type Format, type Look } from './choices';
import { isOutdated, remainingOf, type StillBoard } from './still-board';

export interface ExportWish {
  readonly format: Format;
  readonly targets: readonly ExportTarget[];
  readonly look: Look;
  /** The only object in it, whose rows and columns then make up the file. */
  readonly table: ObjectOf<'table'> | null;
}

export type FileMaker = Pick<OpenedExport, 'draw' | 'create' | 'close'>;

export interface FileSource {
  /** Of the board. */
  readonly name: string;
  /** All of them as of now. */
  readonly view: () => DocumentView;
  readonly mayName: () => boolean;
  /** Whether the person who began may still take something along. */
  readonly mayExport: () => boolean;
  readonly open: (view: DocumentView) => Promise<FileMaker>;
  /** Asks who may be named in a table. */
  readonly learnNames: () => Promise<void>;
}

export interface ShownExport {
  readonly opened: FileMaker;
  /** What it shows. */
  readonly still: StillBoard;
}

interface MadeFile {
  readonly content: Blob;
  readonly name: string;
}

/**
 * Makes the files and hands them to the browser. Answers whether it has got everything. If something
 * may no longer be seen by the time a file is there, that file is made once more without it.
 */
export async function makeFiles(
  source: FileSource,
  begun: ShownExport,
  wish: ExportWish,
): Promise<boolean> {
  const later: FileMaker[] = [];
  const open: FileSource['open'] = async (view) => {
    const opened = await source.open(view);
    later.push(opened);
    return opened;
  };
  try {
    const hasSaved = await saveAll({ ...source, open }, begun, wish);
    if (!hasSaved && later.length > 0 && source.mayExport())
      throw new Error('Nothing is left to save.');
    return hasSaved;
  } finally {
    for (const opened of later) opened.close();
  }
}

async function saveAll(source: FileSource, begun: ShownExport, wish: ExportWish): Promise<boolean> {
  let shown = begun;
  let hasSaved = false;
  for (const targets of targetsByFile(wish)) {
    const made = await makeCurrent(source, shown, wish, targets);
    if (!source.mayExport()) return false;
    ({ shown } = made);
    if (made.file === null) continue;
    saveFile(made.file.content, made.file.name);
    hasSaved = true;
  }
  return hasSaved;
}

async function makeCurrent(
  source: FileSource,
  shown: ShownExport,
  wish: ExportWish,
  targets: readonly ExportTarget[],
): Promise<{ readonly shown: ShownExport; readonly file: MadeFile | null }> {
  const file = await makeOne(source, shown.opened, wish, targets);
  if (!mustRepeat(source, shown)) return { shown, file };
  const remaining = await openRemaining(source, shown.still);
  const again = await makeOne(source, remaining.opened, wish, targets);
  if (mustRepeat(source, remaining)) throw new Error('The board has changed once more.');
  return { shown: remaining, file: again };
}

/** Only a document has pages and only a table has rows, every other file shows one target. */
function targetsByFile({ format, targets }: ExportWish): (readonly ExportTarget[])[] {
  return format === 'png' || format === 'svg' ? targets.map((target) => [target]) : [targets];
}

function mustRepeat({ view, mayName, mayExport }: FileSource, { still }: ShownExport): boolean {
  return mayExport() && isOutdated(still, view(), mayName());
}

async function openRemaining(
  { view, mayName, open }: FileSource,
  former: StillBoard,
): Promise<ShownExport> {
  const still = remainingOf(former, view(), mayName());
  return { still, opened: await open(still.view) };
}

/** Null if there is nothing to draw. */
async function makeOne(
  source: FileSource,
  opened: FileMaker,
  { format, look, table }: ExportWish,
  targets: readonly ExportTarget[],
): Promise<MadeFile | null> {
  const [wanted] = filesOf(format, await opened.draw(targets));
  if (wanted === undefined) return null;
  const name = fileNameOf([source.name, wanted.title ?? ''].join(' '), format);
  if (format === 'csv' && table !== null) {
    return { name, content: new Blob([toCsv(tableCells(table))], { type: 'text/csv' }) };
  }
  if (format === 'csv') await source.learnNames();
  return { name, content: await opened.create(format, wanted.drawings, look) };
}
