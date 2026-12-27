import { expect, it } from 'vitest';
import { type DocumentView } from './client/index.ts';
import { type BoardObject } from './objects.ts';
import { acceptedBy, applyTo } from './test-support/applying.ts';
import { noteObject, objectOf, testId } from './test-support/factories.ts';
import { notesInStack } from './stacks.ts';

const [stack, first, second, third, other] = [
  testId(1),
  testId(2),
  testId(3),
  testId(4),
  testId(5),
];

function view(...objects: BoardObject[]): DocumentView {
  const byId = new Map(objects.map((object) => [object.id, object]));
  return { size: byId.size, get: (id) => byId.get(id), ids: () => byId.keys() };
}

it('NOT-10 AK1: with several notes should name those of the stack from the top one down', () => {
  const objects = view(
    noteObject(first, { parent: stack, rank: 'V00002' }),
    noteObject(second, { parent: stack, rank: null }),
    noteObject(third, { parent: stack, rank: 'V00001' }),
    noteObject(other, { rank: 'V00000' }),
    objectOf('stack', stack),
  );

  expect(notesInStack(stack, objects)).toEqual([third, first, second]);
});

it('NOT-10 AK1: with something else than a note should not take it in', () => {
  const objects = [objectOf('stack', stack), objectOf('shape', other)];

  const { result } = applyTo(objects, [{ op: 'set', object: other, props: { parent: stack } }]);

  expect(result).toMatchObject({ status: 'rejected', reason: 'invalid', object: other });
});

it('NOT-10 AK1: with the stack deleted should let its notes go', () => {
  const objects = [objectOf('stack', stack), noteObject(first, { parent: stack, rank: 'V00001' })];

  const { state } = acceptedBy(objects, [{ op: 'delete', object: stack }]);

  expect(state.objects.get(first)?.props.parent).toBeNull();
});
