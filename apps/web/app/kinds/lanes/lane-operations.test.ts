import {
  lanesOf,
  leastLaneLength,
  leastLaneSize,
  type BoardObject,
  type DocumentView,
  type Operation,
  type Id,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { boardObject, savedWith } from '../../board/test-support';
import {
  insertLane,
  lanesTemplate,
  moveLane,
  removeLane,
  resizeLane,
  resizeLanes,
  toLane,
  turnLanes,
} from './lane-operations';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const [first, second, third] = [id(1), id(2), id(3)];
const lanes = boardObject('lanes', lanesTemplate([first, second, third]).props, {
  id: id(10),
});
const holder = lanes;

/** A note in the middle of a lane. */
function noteIn(lane: number, number: number): BoardObject {
  const place = { x: 20, y: lane * 200 + 20, parent: lanes.id };
  return boardObject('note', place, { id: id(number) });
}
const [above, below] = [noteIn(0, 21), noteIn(1, 22)];

function viewOf(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (key) => byId.get(key), ids: () => byId.keys() };
}
const view = viewOf(holder, above, below);

/** The board after the operations. */
function after(operations: readonly Operation[]) {
  const objects = new Map(
    [holder, above, below].map<[Id, BoardObject]>((object) => [object.id, object]),
  );
  for (const operation of operations) {
    const object = objects.get(operation.object);
    if (operation.op !== 'set' || object === undefined) continue;
    objects.set(object.id, savedWith(object, operation.props));
  }
  const changed = objects.get(lanes.id);
  if (changed?.kind !== 'lanes') throw new Error('The lanes are missing');
  const propsOf = (object: BoardObject) => objects.get(object.id)?.props;
  return { order: lanesOf(changed.props).map((lane) => lane.id), propsOf };
}

it('OBJ-13 AK1: with a new lane should place it behind the chosen one', () => {
  const { order } = after(insertLane(lanes, first, id(4), view));

  expect(order).toEqual([first, id(4), second, third]);
});

it('OBJ-13 AK2: with a new lane before others should move what lies in them', () => {
  const { propsOf } = after(insertLane(lanes, first, id(4), view));

  expect(propsOf(above)?.y).toBe(20);
  expect(propsOf(below)?.y).toBe(420);
});

it('OBJ-13 AK2: with two lanes exchanged should exchange what lies in them', () => {
  const { order, propsOf } = after(moveLane(lanes, first, 1, view));

  expect(order).toEqual([second, first, third]);
  expect(propsOf(above)?.y).toBe(220);
  expect(propsOf(below)?.y).toBe(20);
});

it('OBJ-13 AK1: with the first lane moved up should change nothing', () => {
  expect(moveLane(lanes, first, -1, view)).toEqual([]);
});

it('OBJ-13 AK1: with a wider lane should move only the ones behind it', () => {
  const { propsOf } = after(resizeLane(lanes, first, 260, view));

  expect(propsOf(above)?.y).toBe(20);
  expect(propsOf(below)?.y).toBe(280);
});

it('OBJ-13 AK1: with a size too small to see should keep the least one', () => {
  const [change] = resizeLane(lanes, third, 1, view);

  expect(change).toMatchObject({ props: { [`lanes/${third}`]: { size: leastLaneSize } } });
});

it('OBJ-13 AK1: with rows turned into columns should keep every object in its lane, as far along as before', () => {
  const inSecond = boardObject('note', { x: 300, y: 200, parent: lanes.id }, { id: id(25) });

  const operations = turnLanes(lanes, viewOf(holder, inSecond));

  expect(operations).toEqual([
    { op: 'set', object: lanes.id, props: { direction: 'columns', length: 980 } },
    // 120 behind the room for the title, which is only 100 high.
    { op: 'set', object: inSecond.id, props: { x: 200, y: 180 } },
  ]);
});

it('OBJ-13 AK1: with columns turned into rows should have everything where rows had it', () => {
  const upright = { ...lanes.props, direction: 'columns', length: 840 } as const;
  const turned = { ...lanes, props: upright };
  const inSecond = boardObject('note', { x: 200, y: 180, parent: lanes.id }, { id: id(25) });

  const operations = turnLanes(turned, viewOf(turned, inSecond));

  expect(operations).toEqual([
    { op: 'set', object: lanes.id, props: { direction: 'rows', length: 960 } },
    { op: 'set', object: inSecond.id, props: { x: 300, y: 200 } },
  ]);
});

it('OBJ-13 AK3: with a lane removed should leave its objects where they are', () => {
  const { order, propsOf } = after(removeLane(lanes, first, view));

  expect(order).toEqual([second, third]);
  expect(propsOf(above)?.y).toBe(20);
});

it('OBJ-13 AK3: with an object outside after removing a lane should set it free', () => {
  const last = noteIn(2, 23);

  const operations = removeLane(lanes, third, viewOf(holder, last));

  expect(operations).toContainEqual({ op: 'set', object: last.id, props: { parent: null } });
});

it('OBJ-13 AK3: with a single lane should keep it', () => {
  const single = boardObject('lanes', lanesTemplate([first]).props, { id: id(10) });

  const operations = removeLane(single, first, viewOf(single));

  expect(operations).toEqual([]);
});

it('OBJ-13 AK2: with another lane chosen should keep the place within the lane', () => {
  const { propsOf } = after(toLane(above.id, lanes, third, view));

  expect(propsOf(above)).toMatchObject({ x: 20, y: 420, parent: lanes.id });
});

it('OBJ-13 AK2: with its own lane chosen should change nothing', () => {
  expect(toLane(above.id, lanes, first, view)).toEqual([]);
});

it('OBJ-13 AK1: with shorter lanes should set free what no longer fits', () => {
  const far = boardObject('note', { x: 700, y: 20, parent: lanes.id }, { id: id(24) });

  const operations = resizeLanes(lanes, 400, viewOf(holder, above, far));

  expect(operations).toEqual([
    { op: 'set', object: lanes.id, props: { length: 400 } },
    { op: 'set', object: far.id, props: { parent: null } },
  ]);
});

it('OBJ-13 AK1: with a length too short for the titles should keep the least one', () => {
  const [change] = resizeLanes(lanes, 10, viewOf(holder));

  expect(change).toMatchObject({ props: { length: leastLaneLength } });
});
