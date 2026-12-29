import type { Engine, TableGrid } from '@zukumi/engine';
import {
  columnTitleField,
  kanbanColumn,
  kanbanColumnsOf,
  kinds,
  lanePlaces,
  type DocumentView,
  type Id,
  type ObjectOf,
} from '@zukumi/model';
import { insertColumn } from './kanban/kanban-operations';
import { insertLane } from './lanes/lane-operations';
import type { Lined } from './lined';
import { nextInNewLine, type NextField } from './next-field';
import type { TableLine } from './table/table-operations';

/** Where the rows and columns lie. A side without any stays empty. */
export function linesOn(object: Lined, engine: Pick<Engine, 'tableGrid'>): TableGrid | null {
  switch (object.kind) {
    case 'table':
      return engine.tableGrid(object.id);
    case 'kanban':
      return kanbanLines(object);
    case 'lanes':
      return laneLines(object);
  }
}

/** Every line ends in the middle of the gap behind its column. */
export function kanbanLines({ props }: ObjectOf<'kanban'>): TableGrid {
  const { gap } = kanbanColumn[props.density];
  let start = gap / 2;
  const columns = kanbanColumnsOf(props).map(({ id, value: { width } }) => {
    const track = { id, start, size: width + gap };
    start += track.size;
    return track;
  });
  const width = start + gap / 2;
  return { rows: [], columns, width, height: props.height };
}

function laneLines({ props }: ObjectOf<'lanes'>): TableGrid {
  const lanes = lanePlaces(props);
  const across = lanes.reduce((sum, { size }) => sum + size, 0);
  return props.direction === 'rows'
    ? { rows: lanes, columns: [], width: props.length, height: across }
    : { rows: [], columns: lanes, width: across, height: props.length };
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
  view: DocumentView,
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
      const operations = insertLane(object, after, added, view);
      return operations.length === 0 ? null : { field: `title/${added}`, operations };
    }
  }
}
