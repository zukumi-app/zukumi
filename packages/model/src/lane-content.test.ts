import { expect, it } from 'vitest';
import type { DocumentView } from './client/index.ts';
import type { LanesProps } from './kinds/lanes.ts';
import { laneOf, lanePlaces, lanesChange } from './lane-content.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject, ObjectOf } from './objects.ts';
import { noteObject, objectOf, testId } from './test-support/factories.ts';

const [holder, first, second, third] = [testId(1), testId(2), testId(3), testId(4)];
const [above, below] = [testId(5), testId(6)];
const lane = (rank: number, size = 200) => ({ rank: `V0000${String(rank)}`, size });

function lanes(props: Partial<LanesProps> = {}): ObjectOf<'lanes'> {
  const changed = withProps(objectOf('lanes', holder), {
    ...{ x: 100, y: 100, direction: 'rows', length: 960 },
    [`lanes/${first}`]: lane(1),
    [`lanes/${second}`]: lane(2),
    [`lanes/${third}`]: lane(3),
    ...props,
  });
  if (changed.kind !== 'lanes') throw new Error('These are lanes.');
  return changed;
}

function view(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

/** One note in each of the first two rows. */
const notes = [
  noteObject(above, { x: 300, y: 100, parent: holder }),
  noteObject(below, { x: 300, y: 300, parent: holder }),
];

it('OBJ-13 AK1: with several lanes should place them one after the other in their order', () => {
  const { props } = lanes({ [`lanes/${third}`]: lane(0, 80) });

  expect(lanePlaces(props)).toEqual([
    { id: third, start: 0, size: 80 },
    { id: first, start: 80, size: 200 },
    { id: second, start: 280, size: 200 },
  ]);
});

it('OBJ-13 AK2: with a larger lane should move only what lies behind it', () => {
  const change = { [`lanes/${first}`]: lane(1, 260) };

  const changes = lanesChange(lanes(), change, view(lanes(), ...notes));

  expect([...changes]).toEqual([
    [holder, change],
    [below, { x: 300, y: 360 }],
  ]);
});

it('OBJ-13 AK2: with two lanes exchanged should exchange what lies in them', () => {
  const change = { [`lanes/${first}`]: lane(1), [`lanes/${second}`]: lane(0) };

  const changes = lanesChange(lanes(), change, view(lanes(), ...notes));

  expect([changes.get(above), changes.get(below)]).toEqual([
    { x: 300, y: 300 },
    { x: 300, y: 100 },
  ]);
});

it('OBJ-13 AK2: with a frame in a lane should move what the frame holds as well', () => {
  const frame = withProps(objectOf('frame', above), {
    ...{ x: 300, y: 310, width: 180, height: 180, parent: holder },
  });
  const inside = noteObject(below, { x: 310, y: 320, scale: 0.5, parent: above });
  const change = { [`lanes/${first}`]: lane(1, 210) };

  const changes = lanesChange(lanes(), change, view(lanes(), frame, inside));

  expect(changes.get(below)).toEqual({ x: 310, y: 330 });
});

it('OBJ-13 AK3: with a removed lane should leave its objects where they are', () => {
  const change = { [`lanes/${first}`]: null };

  const changes = lanesChange(lanes(), change, view(lanes(), ...notes));

  expect(changes.has(above)).toBe(false);
  expect(changes.get(below)).toEqual({ x: 300, y: 100 });
});

it('OBJ-13 AK2: with columns should tell the lane by the place from left to right', () => {
  const columns = lanes({ direction: 'columns' });

  const found = [100, 300, 2_000].map((x) =>
    laneOf(noteObject(above, { x, y: 120 }), columns, view(columns)),
  );

  expect(found).toEqual([first, second, third]);
});

it('OBJ-13: with no lanes left should name none', () => {
  const none = { [`lanes/${first}`]: null, [`lanes/${second}`]: null, [`lanes/${third}`]: null };
  const empty = lanes(none);

  const found = laneOf(noteObject(above), empty, view(empty));

  expect(found).toBeNull();
});
