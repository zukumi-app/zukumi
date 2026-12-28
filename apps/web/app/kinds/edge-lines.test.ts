import type { DocumentView, Operation } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { addLine, linesOn, mostLines } from './edge-lines';
import { kanbanTemplate } from './kanban/kanban-operations';
import { lanesTemplate } from './lanes/lane-operations';
import { growsDown, isLined, type Lined } from './lined';

const engine = { tableGrid: vi.fn(() => null) };
const nothing: DocumentView = viewOf();

function lined(...[kind, props]: Parameters<typeof boardObject>): Lined {
  const object = boardObject(kind, props);
  if (!isLined(object)) throw new Error('Has neither rows nor columns');
  return object;
}
const kanban = (...ids: string[]) => lined('kanban', kanbanTemplate(ids).props);
const lanes = (direction: 'rows' | 'columns', ...ids: string[]) =>
  lined('lanes', { ...lanesTemplate(ids).props, direction });

const changed = (operations: readonly Operation[] = []) =>
  operations.flatMap((operation) => (operation.op === 'set' ? Object.keys(operation.props) : []));

it('OBJ-10 AK3: with a kanban board should end every column in the middle of the gap', () => {
  const grid = linesOn(kanban('a', 'b'), engine);

  expect(grid?.rows).toEqual([]);
  expect(grid?.columns.map(({ start, size }) => start + size)).toEqual([282, 558]);
  expect(grid?.width).toBe(564);
});

it.each([
  ['rows', 'columns'],
  ['columns', 'rows'],
] as const)(
  'OBJ-13 AK4: with swimlanes as %s should have lines there and no %s',
  (direction, other) => {
    const grid = linesOn(lanes(direction, 'a', 'b'), engine);

    expect(grid?.[direction]).toEqual([
      { id: 'a', start: 0, size: 200 },
      { id: 'b', start: 200, size: 200 },
    ]);
    expect(grid?.[other]).toEqual([]);
    expect(grid?.[direction === 'rows' ? 'height' : 'width']).toBe(400);
  },
);

it.each([
  ['OBJ-10 AK3: with a kanban board', kanban('a', 'b'), 'columns/new'],
  ['OBJ-13 AK4: with swimlanes', lanes('rows', 'a', 'b'), 'lanes/new'],
])('%s should add a line and go on writing in its title', (_case, object, entry) => {
  const next = addLine(object, { line: 'rows', after: 'a' }, 'new', viewOf(object));

  expect(changed(next?.operations)).toEqual([entry]);
  expect(next?.field).toBe('title/new');
});

it.each([
  ['OBJ-10 AK3: with a kanban board', kanban],
  ['OBJ-13 AK4: with swimlanes', (...ids: string[]) => lanes('rows', ...ids)],
])('%s as large as it may be should add nothing', (_case, create) => {
  const most = mostLines(create('a'), 'columns');
  const ids = Array.from({ length: most }, (_, index) => `line-${String(index)}`);

  expect(most).toBeGreaterThan(1);
  expect(addLine(create(...ids), { line: 'columns', after: 'line-0' }, 'new', nothing)).toBeNull();
});

it('OBJ-13 AK4: with something in the lane behind should move it along in the same step', () => {
  const object = lanes('rows', 'a', 'b');
  const note = boardObject('note', { x: 300, y: 200, parent: object.id });

  const next = addLine(object, { line: 'rows', after: 'a' }, 'new', viewOf(object, note));

  expect(next?.operations).toContainEqual({
    op: 'set',
    object: note.id,
    props: { x: 300, y: 400 },
  });
});

it.each([
  ['a table', lined('table'), true],
  ['a kanban board', kanban('a'), false],
  ['swimlanes as rows', lanes('rows', 'a'), true],
  ['swimlanes as columns', lanes('columns', 'a'), false],
])('with %s should know whether it grows at the lower edge', (_case, object, isDown) => {
  expect(growsDown(object)).toBe(isDown);
});
