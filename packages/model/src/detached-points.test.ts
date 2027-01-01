import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import { standaloneCopies } from './copies.ts';
import { withCopiedReferences } from './copied-references.ts';
import { linePointsAt } from './geometry/line-points.ts';
import { objectRect, type Lookup } from './geometry/object-geometry.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import type { BoardObject } from './objects.ts';
import { deleteOperations } from './references.ts';
import { acceptedBy } from './test-support/applying.ts';
import { noteObject, objectOf, testId } from './test-support/factories.ts';

const [left, right, line] = [testId(1), testId(2), testId(3)];
const to = (object: string | null, x = 0): ConnectorEnd => ({ object, anchor: null, x, y: 0 });
const notes = [noteObject(left), noteObject(right, { x: 700, y: 60 })];
const points = [
  { at: 0.25, x: 0, y: 150 },
  { at: 0.8, x: 10, y: -90 },
];
const attached = objectOf('connector', line, { start: to(left), end: to(right), points });

const among =
  (objects: readonly BoardObject[]): Lookup =>
  (id) =>
    objects.find((object) => object.id === id);

function placesOf(objects: readonly BoardObject[]) {
  const get = among(objects);
  const connector = get(line);
  if (connector?.kind !== 'connector') throw new Error('unreachable');
  return linePointsAt(connector, get, (target) => objectRect(target, get));
}

function expectSamePlaces(found: ReturnType<typeof placesOf>): void {
  const before = placesOf([...notes, attached]);
  expect(found).toHaveLength(before.length);
  for (const [index, { x, y }] of before.entries()) {
    expect(found[index]?.x).toBeCloseTo(x, 1);
    expect(found[index]?.y).toBeCloseTo(y, 1);
  }
}

it.each<[string, Id[]]>([
  ['at the start', [left]],
  ['at the end', [right]],
  ['at both ends', [left, right]],
])(
  'OBJ-04 AK10: with the object %s deleted should keep the points where they are',
  (...[, gone]) => {
    const objects = [...notes, attached];
    const byId = new Map(objects.map((object) => [object.id, object]));
    const board = { size: byId.size, get: among(objects), ids: () => byId.keys() };

    const operations = deleteOperations(new Set(gone), board);
    const byBrowser = acceptedBy(objects, operations);
    const byServer = acceptedBy(
      objects,
      gone.map((object) => ({ op: 'delete', object })),
    );

    expectSamePlaces(placesOf([...byBrowser.state.objects.values()]));
    expectSamePlaces(placesOf([...byServer.state.objects.values()]));
    expect(byServer.state.objects.get(line)?.props).toEqual(
      byBrowser.state.objects.get(line)?.props,
    );
  },
);

it('OBJ-04 AK10: with the connector copied alone should keep its points where they are', () => {
  expectSamePlaces(placesOf(standaloneCopies([attached], among([...notes, attached]))));
});

it('OBJ-04 AK10: with one of its objects copied along should keep its points where they are', () => {
  const [note] = notes;
  if (note === undefined) throw new Error('unreachable');

  const copies = standaloneCopies([note, attached], among([...notes, attached]));
  const pasted = copies.map((copy) => withCopiedReferences(copy, new Map([[left, left]])));

  expectSamePlaces(placesOf(pasted));
});
