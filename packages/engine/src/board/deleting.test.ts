import type { BoardObject, ConnectorEnd, Id, Point } from '@zukumi/model';
import { expect, it } from 'vitest';
import { testObject } from '../test-support.ts';
import { connectorLook, setUp } from './test-support.ts';

const at = (object: Id | null, anchor: Point | null = null): ConnectorEnd => ({
  ...{ object, anchor },
  ...{ x: 0, y: 0 },
});
const line = (id: Id, start: ConnectorEnd, end: ConnectorEnd, props = {}): BoardObject =>
  testObject(id, 'connector', { ...connectorLook, start, end, ...props });

/** The board of whoever asked for it. Next to the notes "b" and "d" there is the usual one, "a". */
const others = [
  testObject('b', 'note', { x: 600 }),
  testObject('d', 'note', { x: -600 }),
  line('automatic', at('d'), at('a')),
  line('without-target', at('a', { x: 0, y: 0.5 }), at(null)),
  line('fixed', at('d'), at('b', { x: 0.5, y: 0 })),
];

function deleting(ids: readonly Id[], objects: readonly BoardObject[] = others) {
  const { interaction, selection, intents } = setUp(...objects);
  selection.set(ids, 'pointer');
  interaction.run({ type: 'delete' });
  const commits = intents.filter((intent) => intent.type === 'commit');
  const operations = commits.flatMap((commit) => commit.operations);
  const idsOf = (op: string): Id[] =>
    operations.flatMap((each) => (each.op === op ? each.object : [])).sort();
  const along = commits.map((commit) => commit.connectorsAlong);
  return { steps: commits.length, along, gone: idsOf('delete'), freed: idsOf('set') };
}

it('OBJ-04 AK7: with an object deleted should take along automatic ends and what leads nowhere', () => {
  expect(deleting(['a'])).toEqual({
    ...{ steps: 1, along: [2] },
    ...{ gone: ['a', 'automatic', 'without-target'], freed: [] },
  });
});

it('OBJ-04 AK7: with an object deleted at a fixed end should keep the connector with a free end', () => {
  expect(deleting(['b'])).toEqual({
    ...{ steps: 1, along: [undefined] },
    ...{ gone: ['b'], freed: ['fixed'] },
  });
});

it('OBJ-04 AK7: with the objects at both ends deleted should take the connector along', () => {
  const both = [
    ...others.slice(0, 2),
    line('c', at('a', { x: 1, y: 0.5 }), at('b', { x: 0, y: 0 })),
  ];

  expect(deleting(['a', 'b'], both).gone).toEqual(['a', 'b', 'c']);
});

it('OBJ-04 AK7: with only the object at the other, automatic end deleted should take it along', () => {
  expect(deleting(['d']).gone).toEqual(['automatic', 'd', 'fixed']);
});

it('OBJ-04 AK7: with a connector chosen as well should not count it twice', () => {
  expect(deleting(['a', 'automatic'])).toMatchObject({
    ...{ along: [1], gone: ['a', 'automatic', 'without-target'] },
  });
});

it.each(['locked', 'protected'])(
  'OBJ-04 AK7: with a %s connector should leave it with a free end',
  (property) => {
    const fixed = [line('c', at('a'), at(null), { [property]: true })];

    expect(deleting(['a'], fixed)).toMatchObject({ gone: ['a'], freed: ['c'] });
  },
);
