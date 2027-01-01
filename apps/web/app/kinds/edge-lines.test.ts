import type { BoardObject, Operation } from '@zukumi/model';
import { expect, it, vi } from 'vitest';
import { boardObject, viewOf } from '../board/test-support';
import { addLine, linesOn, mostLines } from './edge-lines';
import { kanbanTemplate } from './kanban/kanban-operations';
import { lanesTemplate, type LanesBoard } from './lanes/lane-operations';
import { growsDown, isLined, type Lined } from './lined';

const idOf = (index: number): string =>
  `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`;
/** As the server gives them. Others do not count as entries. */
const ids = {
  a: '00000000-0000-4000-8000-000000000001',
  b: '00000000-0000-4000-8000-000000000002',
  added: '00000000-0000-4000-8000-000000000003',
};

const engine = { tableGrid: vi.fn(() => null) };
const boardWith = (...objects: BoardObject[]): LanesBoard => ({
  view: viewOf(...objects),
  heightOf: () => undefined,
});

function lined(...[kind, props]: Parameters<typeof boardObject>): Lined {
  const object = boardObject(kind, props);
  if (!isLined(object)) throw new Error('Has neither rows nor columns');
  return object;
}
const kanban = (...lines: string[]) => lined('kanban', kanbanTemplate(lines).props);
const lanes = (direction: 'rows' | 'columns', ...lines: string[]) =>
  lined('lanes', { ...lanesTemplate(lines).props, direction });

const changed = (operations: readonly Operation[] = []) =>
  operations.flatMap((operation) => (operation.op === 'set' ? Object.keys(operation.props) : []));

it('OBJ-10 AK3: with a kanban board should end every column in the middle of the gap', () => {
  const grid = linesOn(kanban(ids.a, ids.b), engine, 'ltr');

  expect(grid?.rows).toEqual([]);
  expect(grid?.columns.map(({ start, size }) => start + size)).toEqual([384, 760]);
  expect(grid?.width).toBe(768);
});

it('OBJ-10 AK3: with a kanban board in Arabic should end every column on its left', () => {
  const grid = linesOn(kanban(ids.a, ids.b), engine, 'rtl');

  expect(grid?.columns).toEqual([
    { id: ids.a, start: 384, size: 376 },
    { id: ids.b, start: 8, size: 376 },
  ]);
});

it.each([
  ['rows', 'columns'],
  ['columns', 'rows'],
] as const)(
  'OBJ-13 AK4: with swimlanes as %s should have lines there and no %s',
  (direction, other) => {
    const grid = linesOn(lanes(direction, ids.a, ids.b), engine, 'ltr');

    expect(grid?.[direction]).toEqual([
      { id: ids.a, start: 0, size: 200 },
      { id: ids.b, start: 200, size: 200 },
    ]);
    expect(grid?.[other]).toEqual([]);
    expect(grid?.[direction === 'rows' ? 'height' : 'width']).toBe(400);
  },
);

it.each([
  ['OBJ-10 AK3: with a kanban board', kanban(ids.a, ids.b), `columns/${ids.added}`],
  ['OBJ-13 AK4: with swimlanes', lanes('rows', ids.a, ids.b), `lanes/${ids.added}`],
])('%s should add a line and go on writing in its title', (_case, object, entry) => {
  const next = addLine(object, { line: 'rows', after: ids.a }, ids.added, boardWith(object));

  expect(changed(next?.operations)).toEqual([entry]);
  expect(next?.field).toBe(`title/${ids.added}`);
});

it.each([
  ['OBJ-10 AK3: with a kanban board', kanban],
  ['OBJ-13 AK4: with swimlanes', (...lines: string[]) => lanes('rows', ...lines)],
])('%s as large as it may be should add nothing', (_case, create) => {
  const most = mostLines(create(ids.a), 'columns');
  const all = Array.from({ length: most }, (_, index) => idOf(index));

  expect(most).toBeGreaterThan(1);
  expect(
    addLine(create(...all), { line: 'columns', after: idOf(0) }, ids.added, boardWith()),
  ).toBeNull();
});

it('OBJ-13 AK4: with something in the lane behind should move it along in the same step', () => {
  const object = lanes('rows', ids.a, ids.b);
  const note = boardObject('note', { x: 300, y: 200, parent: object.id });

  const next = addLine(object, { line: 'rows', after: ids.a }, ids.added, boardWith(object, note));

  expect(next?.operations).toContainEqual({
    op: 'set',
    object: note.id,
    props: { x: 300, y: 400 },
  });
});

it.each([
  ['a table', lined('table'), true],
  ['a kanban board', kanban(ids.a), false],
  ['swimlanes as rows', lanes('rows', ids.a), true],
  ['swimlanes as columns', lanes('columns', ids.a), false],
])('with %s should know whether it grows at the lower edge', (_case, object, isDown) => {
  expect(growsDown(object)).toBe(isDown);
});
