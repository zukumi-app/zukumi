import { expect, it } from 'vitest';
import type { Id } from '../base.ts';
import { copyObjects } from '../copy.ts';
import type { Operation } from '../operations.ts';
import { acceptedBy, applyTo } from '../test-support/applying.ts';
import { alice, bob, idSource, noteObject, objectOf, testId } from '../test-support/factories.ts';
import { cloneOperations } from '../text/index.ts';

const [first, second] = [testId(1), testId(2)];
const accounts = new Set([alice, bob]);

function create(object: Id, person: Id): Operation {
  return {
    op: 'create',
    object,
    kind: 'person_figure',
    props: { x: 0, y: 0, order: 'V00000', person },
  };
}

const figure = (id: Id, person: Id) => objectOf('person_figure', id, { person });

it('WRK-09 AK2: with a second figure of a person should keep the first one only', () => {
  const { state, result } = acceptedBy([figure(first, alice)], [create(second, alice)], {
    accounts,
  });

  expect([...state.objects.keys()]).toEqual([first]);
  expect(result.overruled).toEqual([{ object: second, cause: 'changed' }]);
});

it('WRK-09 AK2: with a figure of somebody else should put it next to the first one', () => {
  const { state } = acceptedBy([figure(first, alice)], [create(second, bob)], { accounts });

  expect(state.objects.size).toBe(2);
});

it('WRK-09 AK2: with a deleted figure brought back after a new one should keep the new one', () => {
  const deleted = new Map([[first, figure(first, alice)]]);

  const { state } = acceptedBy([figure(second, alice)], [{ op: 'restore', object: first }], {
    deleted,
  });

  expect([...state.objects.keys()]).toEqual([second]);
});

it('WRK-09 AK3: with a deleted figure of somebody who has left should still bring it back', () => {
  const deleted = new Map([[first, figure(first, bob)]]);

  const { state } = acceptedBy([], [{ op: 'restore', object: first }], {
    deleted,
    accounts: new Set([alice]),
  });

  expect(state.objects.get(first)?.props).toMatchObject({ person: bob });
});

it('WRK-09 AK5: with somebody who has no access should refuse the figure', () => {
  const { result } = applyTo([], [create(first, bob)], { accounts: new Set([alice]) });

  expect(result).toMatchObject({ status: 'rejected', reason: 'invalid' });
});

it('WRK-09 AK2: with the person of a figure changed should refuse it', () => {
  const change: Operation = { op: 'set', object: first, props: { person: bob } };

  const { result } = applyTo([figure(first, alice)], [change], { accounts });

  expect(result.status).toBe('rejected');
});

it('WRK-09 AK2: with a figure copied together with a note should only copy the note', () => {
  const { operations } = cloneOperations([figure(first, alice), noteObject(second)], {
    newId: idSource(),
    by: { x: 0, y: 0 },
    order: { below: null, above: null },
  });

  expect(operations).toMatchObject([{ op: 'create', kind: 'note' }]);
});

it.each(['left_out', 'kept'] as const)(
  'WRK-09: with a board copied and people %s should leave the figures behind',
  (people) => {
    const { objects } = copyObjects([figure(first, alice), noteObject(second)], {
      newId: idSource(),
      people,
    });

    expect(objects.map(({ kind }) => kind)).toEqual(['note']);
  },
);
