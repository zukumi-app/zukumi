import { expect, it } from 'vitest';
import type { DocumentView } from './client/index.ts';
import { standaloneCopies } from './copies.ts';
import type { ConnectorEnd } from './kinds/connector.ts';
import { withConversion } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { deleteOperations } from './references.ts';
import { acceptedBy } from './test-support/applying.ts';
import { noteObject, objectOf, shapeObject, testId } from './test-support/factories.ts';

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
