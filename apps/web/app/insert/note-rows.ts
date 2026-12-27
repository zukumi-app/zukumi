import { limits } from '@zukumi/model';
import { tokens } from '@zukumi/design';

/** Texts of notes in rows. An empty text leaves its place free. */
export type NoteRows = readonly (readonly string[])[];

/** More at once would be hard to look over. */
export const mostNotes = 500;

const listSign = /^\s*(?:[-*•–‣◦▪]|\d{1,3}[.)])\s+(?:\[[ xX]?\]\s+)?/u;
const longestText = new RegExp(`.{1,${String(limits.textCharactersWhileWriting)}}`, 'gsu');

/** One note for each line, or for each cell if the text comes from a table. */
export function noteRows(text: string): NoteRows {
  return isTable(text) ? cellsOf(text) : inRows(linesOf(text));
}

export function isTable(text: string): boolean {
  return text.includes('\t');
}

export function countNotes(rows: NoteRows): number {
  return rows.flat().filter((text) => text !== '').length;
}

/** Without empty lines and without the signs of a list. */
export function linesOf(text: string): string[] {
  return text
    .split(/\r\n?|\n/)
    .map((line) => line.replace(listSign, '').trim())
    .flatMap((line) => line.match(longestText) ?? []);
}

/** Tables come with tabs between the cells. Quotes surround a cell with breaks of its own. */
function cellsOf(text: string): string[][] {
  const rows: string[][] = [[]];
  const cell = /("(?:[^"]|"")*"|[^\t\n]*)(\t|\n|$)/gy;
  const source = text.replaceAll(/\r\n?/g, '\n');
  while (cell.lastIndex < source.length) {
    const [, content = '', end] = cell.exec(source) ?? [];
    rows.at(-1)?.push(unquoted(content).trim().slice(0, limits.textCharactersWhileWriting));
    if (end === '\n') rows.push([]);
  }
  return rows.filter((row) => row.some((content) => content !== ''));
}

function unquoted(content: string): string {
  return /^".*"$/s.test(content) ? content.slice(1, -1).replaceAll('""', '"') : content;
}

function inRows(lines: readonly string[]): string[][] {
  const { perRow } = tokens.boardObjects.series;
  return Array.from({ length: Math.ceil(lines.length / perRow) }, (_, row) =>
    lines.slice(row * perRow, (row + 1) * perRow),
  );
}
