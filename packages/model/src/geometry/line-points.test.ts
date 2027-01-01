import { expect, it } from 'vitest';
import type { Point, Rect } from '../base.ts';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { changedObject, type BoardObject, type ObjectOf } from '../objects.ts';
import { noteObject, objectOf, testId } from '../test-support/factories.ts';
import { linePointsAt, linePointsFrom } from './line-points.ts';
import { connectorEnds, objectRect, type Lookup } from './object-geometry.ts';

const [left, right, line] = [testId(1), testId(2), testId(3)];
const free = { object: null, anchor: null };

function connector(start: ConnectorEnd, end: ConnectorEnd): ObjectOf<'connector'> {
  const object = objectOf('connector', line, { start, end });
  if (object.kind !== 'connector') throw new Error('unreachable');
  return object;
}

function through(
  object: ObjectOf<'connector'>,
  places: readonly Point[],
  get: Lookup,
): ObjectOf<'connector'> {
  return changedObject(object, { points: linePointsFrom(object, places, get, rectWith(get)) });
}

const rectWith =
  (get: Lookup) =>
  (target: BoardObject): Rect =>
    objectRect(target, get);
const among =
  (...objects: BoardObject[]): Lookup =>
  (id) =>
    objects.find((object) => object.id === id);

it('OBJ-04 AK10: with points saved should find them at the same places', () => {
  const object = connector({ ...free, x: 0, y: 0 }, { ...free, x: 300, y: 90 });
  const places = [
    { x: -40, y: 20 },
    { x: 150, y: 200 },
    { x: 400, y: 0 },
  ];

  const found = linePointsAt(through(object, places, among()), among(), rectWith(among()));

  for (const [index, { x, y }] of places.entries()) {
    expect(found[index]?.x).toBeCloseTo(x, 2);
    expect(found[index]?.y).toBeCloseTo(y, 2);
  }
});

it('OBJ-04 AK10: with both ends at the same place should keep the point beside it', () => {
  const object = connector({ ...free, x: 5, y: 5 }, { ...free, x: 5, y: 5 });

  const led = through(object, [{ x: 50, y: 60 }], among());

  expect(linePointsAt(led, among(), rectWith(among()))).toEqual([{ x: 50, y: 60 }]);
});

it('OBJ-04 AK10: with one object moved should take a point along by its share of the way', () => {
  const object = connector(
    { ...free, object: left, x: 0, y: 0 },
    { ...free, object: right, x: 0, y: 0 },
  );
  const before = among(noteObject(left), noteObject(right, { x: 400 }));
  const led = through(object, [{ x: 300, y: 300 }], before);
  const after = among(noteObject(left), noteObject(right, { x: 400, y: 200 }));

  expect(linePointsAt(led, after, rectWith(after))).toEqual([{ x: 300, y: 400 }]);
});

it('OBJ-04 AK10: with a point below two objects should leave them at their lower sides', () => {
  const object = connector(
    { ...free, object: left, x: 0, y: 0 },
    { ...free, object: right, x: 0, y: 0 },
  );
  const get = among(noteObject(left), noteObject(right, { x: 400 }));

  const { start, end } = connectorEnds(through(object, [{ x: 300, y: 900 }], get), get);

  expect([start.side, end.side]).toEqual(['bottom', 'bottom']);
});
