import {
  cellField,
  isBlank,
  textOf,
  type Mark,
  type ObjectOf,
  type Operation,
  type OwnText,
  type TextChange,
} from '@zukumi/model';
import {
  lookOf,
  withLooks,
  type CellLook,
  type CellPlace,
  type LookMark,
} from '@zukumi/model/tables';
import type { BoardSession } from '../../connection/board-session';
import type { TextTools } from '../../connection/session-contract';
import {
  attributesOf,
  colorIn,
  common,
  switchesIn,
  type TextStyle,
  type TextStyleChange,
} from '../../selection/text-style';

type Table = ObjectOf<'table'>;

/** What some cells have in common. `null` stands for the size of the table. */
export function styleOf(table: Table, cells: readonly CellPlace[]): TextStyle {
  const marks = cells.flatMap((cell) => marksIn(table, cell));
  return {
    fontSize: common(cells.map((cell) => lookOf(table.props, cell).fontSize ?? null)),
    switches: switchesIn(marks),
    color: common(marks.map(colorIn)),
  };
}

/** The marks of every piece of text in a cell, or those its first text will have. */
function marksIn({ props, texts }: Table, cell: CellPlace): (readonly Mark[])[] {
  const content = texts[cellField(cell.row, cell.column)]?.content;
  if (content === undefined || isBlank(content)) return [lookOf(props, cell).marks ?? []];
  return content.content.flatMap(({ content: nodes = [] }) => nodes.map(({ marks = [] }) => marks));
}

export interface StyledCells {
  readonly operations: Operation[];
  readonly texts: OwnText[];
  /** For undo. */
  readonly contents: TextChange[];
}

/**
 * Changes the text that is there, and notes the same for text that comes later. A size belongs to the
 * cell alone.
 */
export function styledCells(
  table: Table,
  cells: readonly CellPlace[],
  change: TextStyleChange,
  withLook: TextTools['withLook'],
): StyledCells {
  const { id: object, props } = table;
  const looks = withLooks(
    props,
    cells.map((cell) => [cell, changedLook(lookOf(props, cell), change)]),
  );
  const contents: TextChange[] = [];
  const operations: Operation[] =
    Object.keys(looks).length === 0 ? [] : [{ op: 'set', object, props: looks }];
  if (change.type === 'size') return { operations, texts: [], contents };
  const attributes = attributesOf(change);
  for (const { row, column } of cells) {
    const field = cellField(row, column);
    const text = textOf(table, field);
    if (text === undefined || isBlank(text.content)) continue;
    const { update, after } = withLook(text, attributes);
    operations.push({ op: 'text', object, field, generation: text.generation, update });
    contents.push({ object, field, before: text.content, after });
  }
  const texts = contents.map(({ field, after }) => ({ object, field, content: after }));
  return { operations, texts, contents };
}

function changedLook(look: CellLook, change: TextStyleChange): CellLook {
  if (change.type === 'size') return withSize(look, change.fontSize);
  const { marks: before = [], ...others } = look;
  const type = change.type === 'color' ? 'color' : change.name;
  const marks = [...before.filter((mark) => mark.type !== type), ...markFor(change)];
  return marks.length === 0 ? others : { ...others, marks };
}

export function withSize({ marks }: CellLook, fontSize: number | null): CellLook {
  return { ...(fontSize !== null && { fontSize }), ...(marks !== undefined && { marks }) };
}

function markFor(change: Exclude<TextStyleChange, { type: 'size' }>): LookMark[] {
  if (change.type === 'switch') return change.isOn ? [{ type: change.name }] : [];
  return change.color === null ? [] : [{ type: 'color', attrs: { color: change.color } }];
}

/** One step for undo, whatever it changes. */
export async function styleCells(
  session: Pick<BoardSession, 'view' | 'perform' | 'textTools'>,
  object: string,
  cells: readonly CellPlace[],
  change: TextStyleChange,
): Promise<void> {
  const { withLook } = await session.textTools();
  const table = session.view.get(object);
  if (table?.kind !== 'table') return;
  const there = cells.filter(
    ({ row, column }) => textOf(table, cellField(row, column)) !== undefined,
  );
  const gesture = styledCells(table, there, change, withLook);
  if (gesture.operations.length === 0) return;
  session.perform({ ...gesture, selectBefore: [object], selectAfter: [object] });
}
