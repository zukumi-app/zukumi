import { expect, it } from 'vitest';
import type { Id } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { standaloneCopies } from './copies.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import { limits } from './limits.ts';
import { withConversion } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { deleteOperations, remainingObjects, targetsFirst } from './references.ts';
import { acceptedBy } from './test-support/applying.ts';
import { boardState, noteObject, objectOf, shapeObject, testId } from './test-support/factories.ts';

const [note, other, line, frame] = [testId(1), testId(2), testId(3), testId(4)];

function view(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

function to(object: string | null, x = 0): ConnectorEnd {
  return { object, anchor: null, x, y: 0 };
}

it('OBJ-04 AK7: with a deleted note should first free its connector where it touches now', () => {
  const connector = objectOf('connector', line, { start: to(note), end: to(null, 900) });

  expect(deleteOperations(new Set([note]), view(noteObject(note), connector))).toEqual([
    { op: 'set', object: line, props: { start: { object: null, anchor: null, x: 200, y: 100 } } },
    { op: 'delete', object: note },
  ]);
});

it('OBJ-04 AK7: with the connector deleted as well should not change it before', () => {
  const connector = objectOf('connector', line, { start: to(note), end: to(null, 900) });

  const operations = deleteOperations(new Set([note, line]), view(noteObject(note), connector));

  expect(operations.map(({ op }) => op)).toEqual(['delete', 'delete']);
});

it('OBJ-04 AK7: with free text should use the height the browser has measured', () => {
  const text = objectOf('text', note, { width: 100 });
  const connector = objectOf('connector', line, { start: to(note), end: to(null, 900) });

  const [first] = deleteOperations(new Set([note]), view(text, connector), () => 80);

  expect(first).toMatchObject({ props: { start: { x: 100, y: 40 } } });
});

it('OBJ-04 AK7: with the operations of the browser should leave nothing for the server to add', () => {
  const connector = objectOf('connector', line, { start: to(note), end: to(other) });
  const objects = [
    noteObject(note, { parent: frame }),
    noteObject(other),
    connector,
    objectOf('frame', frame),
  ];
  const operations = deleteOperations(new Set([note, frame]), view(...objects));

  const { entry } = acceptedBy(objects, operations);

  const detached = entry.operations.filter(({ op }) => op === 'set');
  expect(detached).toHaveLength(operations.filter(({ op }) => op === 'set').length);
});

it('SVE-04 AK2: with objects deleted and brought back one by one should keep what they refer to', () => {
  const connector = objectOf('connector', line, { start: to(note), end: to(null, 900) });
  const objects = [objectOf('frame', frame), noteObject(note, { parent: frame }), connector];
  const deleting = deleteOperations(new Set([frame, note, line]), view(...objects));
  const deleted = new Map<Id, BoardObject>();
  let state = boardState(objects);
  const apply = (operation: Operation): void => {
    const applied = acceptedBy([...state.objects.values()], [operation], { deleted });
    for (const each of applied.deleted) deleted.set(each.id, each);
    state = applied.state;
  };

  for (const operation of deleting) apply(operation);
  for (const { object } of deleting.toReversed()) apply({ op: 'restore', object });

  expect(state.objects.get(note)?.props.parent).toBe(frame);
  expect(state.objects.get(line)?.props).toMatchObject({ start: { object: note } });
});

it('WRK-13 AK2: with a hidden note should keep the rest as it was, but not where its connector led', () => {
  const kept = noteObject(other, { x: 1_000 });
  const connector = objectOf('connector', line, { start: to(note, 150), end: to(other, 1_000) });
  const freed = { start: to(null, 400), end: to(other, 1_100) };
  const now = view(
    noteObject(other, { x: 2_000 }),
    objectOf('connector', line, { ...freed, strokeWidth: 4 }),
  );

  const objects = remainingObjects(view(noteObject(note), kept, connector), now);

  expect(objects).toEqual([kept, { ...connector, props: { ...connector.props, ...freed } }]);
});

it('Q-05: with a chain as long as a board can hold should still order every object', () => {
  const chain = Array.from({ length: limits.objectsPerBoard }, (_, index) =>
    objectOf('mindmap_node', testId(index + 1), { parent: testId(index + 2) }),
  );

  const ordered = targetsFirst(chain, (object) => object);

  expect(ordered.map(({ id }) => id)).toEqual(chain.map(({ id }) => id).toReversed());
});

it('with many items should ask for the object of each only once', () => {
  const objects = [testId(1), testId(2)].map((id) => objectOf('note', id));
  const asked: unknown[] = [];

  targetsFirst(objects, (object) => {
    asked.push(object);
    return object;
  });

  expect(asked).toEqual(objects);
});

it('ZFL-16 AK2: with copies for the clipboard should leave out author, former kind and what lies outside', () => {
  const converted = withConversion(shapeObject(note, { parent: frame }), {
    kind: 'shape',
    props: { ...shapeObject(note, { parent: frame }).props },
    retained: { author: testId(9) },
  });

  const [copy, written] = standaloneCopies([converted, noteObject(other)], () => undefined);

  expect(copy).not.toHaveProperty('retained');
  expect(copy?.props.parent).toBeNull();
  expect(written?.props).toMatchObject({ author: null });
});
