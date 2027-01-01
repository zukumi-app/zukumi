import {
  columnsOf,
  type Id,
  type ObjectOf,
  type Operation,
  orderBetween,
  type Point,
  rowsOf,
  withFirstColumnKept,
} from '@zukumi/model';
import { looksWithoutLine } from '@zukumi/model/tables';
import type { LineName } from '../contract.ts';
import type { Acting } from './acting.ts';

interface Chosen {
  readonly table: ObjectOf<'table'>;
  readonly line: LineName;
}

function chosenIn({ chosenLine, resizable }: Acting): Chosen | null {
  if (chosenLine === null || resizable?.object.kind !== 'table') return null;
  return { table: resizable.object, line: chosenLine };
}

/** Deletes the chosen row or column of a table and goes on with its neighbour. */
export function deleteChosenLine(acting: Acting): void {
  const chosen = chosenIn(acting);
  if (chosen === null) return;
  const { table, line } = chosen;
  const removal = lineRemoved(table, line);
  if (removal === null) return;
  const { scene } = acting;
  const kept = withFirstColumnKept([removal.operation], () => table, scene.direction);
  acting.commit(kept, [table.id]);
  // The same key once more must not delete the whole table.
  acting.chosenPart = { object: table.id, line: removal.next };
}

/** Moves the chosen row up or down, or the chosen column to the left or right. */
export function nudgeChosenLine(acting: Acting, { x, y }: Point): void {
  const chosen = chosenIn(acting);
  if (chosen === null) return;
  const { table, line } = chosen;
  const onwards = acting.scene.direction === 'rtl' ? -x : x;
  const way = line.startsWith('rows/') ? y : onwards;
  if (way === 0) return;
  const move = lineMoved(table, line, way > 0 ? 1 : -1);
  if (move !== null) acting.commit([move], [table.id]);
}

/** The one row or column of a table that keys and buttons mean. */
export interface ChosenLine {
  readonly object: Id;
  readonly line: LineName;
}

/**
 * Takes a row or a column out of a table, and names the one in its place. Null for the last one, the
 * table itself can be deleted.
 */
function lineRemoved(
  { id, props }: ObjectOf<'table'>,
  line: LineName,
): { readonly operation: Operation; readonly next: LineName } | null {
  const { at, others } = placeAmong(props, line);
  const neighbour = others[at] ?? others[at - 1];
  if (neighbour === undefined) return null;
  const kind = line.startsWith('rows/') ? 'rows' : 'columns';
  const next: LineName = `${kind}/${neighbour.id}`;
  const looks = looksWithoutLine(props, kind, line.slice(kind.length + 1));
  return { operation: { op: 'set', object: id, props: { [line]: null, ...looks } }, next };
}

/** Lets a row or a column change places with its neighbour. Null at the edge. */
function lineMoved({ id, props }: ObjectOf<'table'>, line: LineName, by: 1 | -1): Operation | null {
  const { own, at, others } = placeAmong(props, line);
  const to = at + by;
  if (own === undefined || to < 0 || to > others.length) return null;
  const rank = orderBetween(others[to - 1]?.value.rank ?? null, others[to]?.value.rank ?? null);
  return { op: 'set', object: id, props: { [line]: { ...own.value, rank } } };
}

function placeAmong(props: ObjectOf<'table'>['props'], line: LineName) {
  const entries = line.startsWith('rows/') ? rowsOf(props) : columnsOf(props);
  const at = entries.findIndex(({ id }) => line.endsWith(`/${id}`));
  return { own: entries[at], at, others: entries.filter((_entry, index) => index !== at) };
}
