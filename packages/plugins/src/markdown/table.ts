import { partsOf, type Part } from '../parts.ts';
import type { Block, Side } from '../plugin.ts';
import { piecesIn, trimmed } from './pieces.ts';

interface FoundTable {
  readonly block: Extract<Block, { type: 'table' }>;
  /** The first line after it. */
  readonly next: number;
}

const border = /(?<!\\)\|/;
const rowWithBorders = /^\s*\|.*(?<!\\)\|\s*$/;
const cellBelowHead = /^:?-+:?$/;

/** At least two rows, of which the first one is the head. */
export function tableAt(lines: readonly Part[], at: number): FoundTable | null {
  const sides = sidesIn(lines[at + 1]);
  // The line below a head says that this is a table. Without it, every row needs all its borders.
  const row = sides === null ? rowWithBorders : border;
  let next = at;
  while (row.test(lines[next]?.text ?? '')) next += 1;
  if (next < at + 2) return null;
  const rows = lines.slice(at, next).filter((_line, index) => index !== 1 || sides === null);
  const cells = rows.map((line) => cellsIn(line).map(piecesIn));
  return { block: { type: 'table', rows: cells, sides: sides ?? [] }, next };
}

/** Null for a line that does not stand below a head. */
function sidesIn(line: Part | undefined): (Side | null)[] | null {
  if (line === undefined || !border.test(line.text)) return null;
  const cells = cellsIn(line).map(({ text }) => text);
  return cells.every((cell) => cellBelowHead.test(cell)) ? cells.map(sideOf) : null;
}

function sideOf(cell: string): Side | null {
  const isAtStart = cell.startsWith(':');
  if (cell.endsWith(':')) return isAtStart ? 'center' : 'end';
  return isAtStart ? 'start' : null;
}

/** Nothing stands outside of a first or a last border. */
function cellsIn(line: Part): Part[] {
  const cells = partsOf(line, border).map(trimmed);
  if (cells[0]?.text === '') cells.shift();
  if (cells.length > 1 && cells.at(-1)?.text === '') cells.pop();
  return cells;
}
