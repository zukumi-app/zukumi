import type { Engine, TableGrid } from '@zukumi/engine';
import {
  columnTitleField,
  fromTheLeft,
  kanbanColumn,
  kanbanColumnsOf,
  kinds,
  lanePlaces,
  type Direction,
  type Id,
  type ObjectOf,
} from '@zukumi/model';
import { insertColumn } from './kanban/kanban-operations';
import { insertLane, type LanesBoard } from './lanes/lane-operations';
import type { Lined } from './lined';
import { nextInNewLine, type NextField } from './next-field';
import type { TableLine } from './table/table-operations';

/** Where the rows and columns lie. A side without any stays empty. */
export function linesOn(
  object: Lined,
  engine: Pick<Engine, 'tableGrid'>,
  direction: Direction,
): TableGrid | null {
  switch (object.kind) {
    case 'table':
      return engine.tableGrid(object.id);
    case 'kanban':
      return kanbanLines(object, direction);
    case 'lanes':
      return laneLines(object);
  }
}

/** Every line ends in the middle of the gap behind its column. */
export function kanbanLines({ props }: ObjectOf<'kanban'>, direction: Direction): TableGrid {
  const { gap } = kanbanColumn[props.density];
  let start = gap / 2;
  const placed = fromTheLeft(kanbanColumnsOf(props), direction).map(({ id, value }) => {
    const track = { id, start, size: value.width + gap };
    start += track.size;
    return track;
  });
  const columns = fromTheLeft(placed, direction);
  const width = start + gap / 2;
  return { direction, rows: [], columns, width, height: props.height };
}

/** What lies in lanes has a place of its own, so they always begin on the left. */
function laneLines({ props }: ObjectOf<'lanes'>): TableGrid {
  const lanes = lanePlaces(props);
  const across = lanes.reduce((sum, { size }) => sum + size, 0);
  return props.direction === 'rows'
    ? { direction: 'ltr', rows: lanes, columns: [], width: props.length, height: across }
    : { direction: 'ltr', rows: [], columns: lanes, width: across, height: props.length };
}

/** The most rows or columns an object of this kind can have. */
export function mostLines({ kind }: Lined, line: TableLine): number {
  const collections =
    kind === 'lanes' ? kinds.lanes.collections['lanes'] : kinds[kind].collections[line];
  return collections?.most ?? 0;
}

/** Adds an empty row or column, and says where writing goes on. `null` if there is no room for it. */
export function addLine(
  object: Lined,
  { line, after }: { readonly line: TableLine; readonly after: Id },
  added: Id,
  board: LanesBoard,
): NextField | null {
  switch (object.kind) {
    case 'table':
      return nextInNewLine(object, line, after, added);
    case 'kanban': {
      const operation = insertColumn(object, after, added);
      return operation === null
        ? null
        : { field: columnTitleField(added), operations: [operation] };
    }
    case 'lanes': {
      const operations = insertLane(object, after, added, board);
      return operations.length === 0 ? null : { field: `title/${added}`, operations };
    }
  }
}
