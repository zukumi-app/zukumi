import { expect, it } from 'vitest';
import { transactionSchema, type Operation } from './operations.ts';
import { emptyTextField } from './rich-text.ts';
import {
  accepted,
  apply,
  first,
  next,
  note,
  other,
  typed,
} from './test-support/applying-to-note.ts';
import { alice, noteObject, richText, testId } from './test-support/factories.ts';

it('with a text update should save the update together with the new text', () => {
  const operation = typed('Kasse schließen');

  const outcome = accepted(apply([noteObject(note)], [operation]));

  expect(outcome.entry.operations).toEqual([
    { ...operation, content: richText('Kasse schließen'), previous: 1 },
  ]);
  expect(outcome.state.objects.get(note)).toMatchObject({
    texts: { text: { content: richText('Kasse schließen') } },
    changedSeqs: { 'text:text': next },
  });
});

it('with a deleted object should overrule the text', () => {
  expect(accepted(apply([], [typed('late')])).result.overruled).toEqual([
    { object: note, field: 'text', cause: 'deleted' },
  ]);
});

it('with a replaced text should overrule an update of the old one', () => {
  const object = noteObject(note);
  const replaced = { ...object, texts: { text: emptyTextField(other) } };

  expect(accepted(apply([replaced], [typed('late')])).result.overruled).toEqual([
    { object: note, field: 'text', cause: 'text_replaced' },
  ]);
});

const foreignNames = ['caption', 'constructor', '__proto__', 'a\0b', '\ud800', 'x'.repeat(100_000)];

it.each(
  foreignNames.flatMap((name) => [
    { name, board: 'an object', objects: [noteObject(note)] },
    { name, board: 'a deleted object', objects: [] },
  ]),
)(
  'with an unknown text field of $board should reject it without repeating the name',
  ({ name, objects }) => {
    const operation: Operation = {
      op: 'text',
      object: note,
      field: name,
      generation: note,
      update: '',
    };

    expect(apply(objects, [operation]).result).toEqual({
      transaction: first,
      status: 'rejected',
      reason: 'invalid',
      object: note,
    });
  },
);

it.each(
  foreignNames.flatMap((name) => [
    { name, board: 'an object', objects: [noteObject(note)] },
    { name, board: 'a deleted object', objects: [] },
  ]),
)(
  'with an unknown property of $board should reject it without repeating the name',
  ({ name, objects }) => {
    const props = Object.fromEntries([[name, 1]]);

    expect(apply(objects, [{ op: 'set', object: note, props }]).result).toEqual({
      transaction: first,
      status: 'rejected',
      reason: 'invalid',
      object: note,
    });
  },
);

it.each([
  ['set', '{"op":"set","object":"ID","props":{"x":1,"__proto__":{"y":7}}}'],
  ['condition', '{"op":"set","object":"ID","props":{"x":1},"ifUnchangedSince":{"__proto__":1}}'],
  [
    'create',
    '{"op":"create","object":"ID","kind":"note","props":{"x":0,"y":0,"order":"V00000","format":"normal","scale":1,"color":"straw","__proto__":{"author":"x"}}}',
  ],
])('with the key __proto__ in a received %s should reject the transaction', (_case, json) => {
  const operation: unknown = JSON.parse(json.replace('ID', testId(5)));
  const { operations } = transactionSchema.parse({ id: first, operations: [operation] });

  expect(apply([], operations).result).toMatchObject({ status: 'rejected', reason: 'invalid' });
});

it('with a condition for a property it does not write should reject the transaction', () => {
  const operation: Operation = {
    op: 'set',
    object: note,
    props: { x: 1 },
    ifUnchangedSince: { y: 10 },
  };

  expect(apply([noteObject(note)], [operation]).result).toMatchObject({ reason: 'invalid' });
});

it('with the author of a deleted object should reject the change', () => {
  const operation: Operation = { op: 'set', object: note, props: { author: alice } };

  expect(apply([], [operation]).result).toMatchObject({ reason: 'invalid', object: note });
});

it('with a text field objects of the kind do not have should reject the transaction', () => {
  const operation: Operation = { ...typed('text'), field: 'description' };

  expect(apply([noteObject(note)], [operation]).result).toMatchObject({
    reason: 'invalid',
    object: note,
    field: 'description',
  });
});

it('ZUS-05 AK1: with a damaged text update should reject the transaction', () => {
  const operation: Operation = {
    op: 'text',
    object: note,
    field: 'text',
    generation: note,
    update: '####',
  };

  expect(apply([noteObject(note)], [operation]).result).toMatchObject({
    reason: 'invalid',
    object: note,
    field: 'text',
  });
});
