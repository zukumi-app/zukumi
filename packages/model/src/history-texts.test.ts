import { expect, it } from 'vitest';
import { createHistory, type History } from './history.ts';
import { withText } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';
import { noteObject, richText, transaction } from './test-support/factories.ts';
import { id, note, other, step, view } from './test-support/recorded-history.ts';

/** The person has replaced a word in two notes at once. */
function replacedWord(): History {
  const history = createHistory();
  const change = { field: 'text', before: richText('Till'), after: richText('Desk') };
  history.record(
    step({
      contents: [
        { object: note, ...change },
        { object: other, ...change },
      ],
      selectBefore: [note],
      selectAfter: [note, other],
    }),
  );
  const written = [note, other].map((object): Operation => ({
    op: 'text',
    object,
    field: 'text',
    generation: object,
    update: '',
  }));
  history.settle(transaction(id, ...written), {
    transaction: id,
    status: 'accepted',
    seq: 11,
    overruled: [],
    previous: { [note]: 1, [other]: 1 },
  });
  return history;
}

const withContent = (object: string, content: string): BoardObject =>
  withText(noteObject(object), 'text', {
    generation: object,
    content: richText(content),
    state: '',
  });

it('SVE-01 AK3: with a word replaced in several texts should bring all of them back in one step', () => {
  const history = replacedWord();

  const action = history.undo(view([withContent(note, 'Desk'), withContent(other, 'Desk')]));

  expect(action).toEqual({
    type: 'operations',
    operations: [],
    texts: [
      { object: note, field: 'text', content: richText('Till') },
      { object: other, field: 'text', content: richText('Till') },
    ],
    select: [note],
    keptObjects: [],
  });
});

it('SVE-01 AK3: with a replacement taken back should repeat it', () => {
  const history = replacedWord();
  history.undo(view([withContent(note, 'Desk'), withContent(other, 'Desk')]));

  const action = history.redo(view([withContent(note, 'Till'), withContent(other, 'Till')]));

  expect(action).toMatchObject({
    texts: [{ content: richText('Desk') }, { content: richText('Desk') }],
    select: [note, other],
  });
});

it('SVE-01 AK3, ZFL-13 AK2: with a text changed since should leave it and say so', () => {
  const history = replacedWord();

  const action = history.undo(view([withContent(note, 'Desk 2'), withContent(other, 'Desk')]));

  expect(action).toMatchObject({ texts: [{ object: other }], keptObjects: [note] });
});

it('with the object of a replaced text gone should have nothing to say about it', () => {
  expect(replacedWord().undo(view([]))).toBeNull();
});

it('with a page loaded again should have forgotten replaced texts', () => {
  const history = createHistory(replacedWord().serialize());

  expect(history.undo(view([withContent(note, 'Desk')]))).toBeNull();
});

it('WRK-05 AK3: with an object to forget should drop the replacement that names it', () => {
  const history = replacedWord();

  history.forget(new Set([other]));

  expect(history.undo(view([withContent(note, 'Desk')]))).toBeNull();
});

it('WRK-14 AK2: with labels and texts in one step should not store half of it', () => {
  const history = replacedWord();
  const colored = (color: string) => [{ op: 'set' as const, object: note, props: { color } }];
  const contents = [
    { object: note, field: 'text', before: richText('Till'), after: richText('Desk') },
  ];
  history.record(step({ undo: colored('straw'), redo: colored('mint'), contents }));

  const restored = createHistory(history.serialize());

  expect(restored.undo(view([noteObject(note, { color: 'mint' })]))).toBeNull();
});

it('SVE-01 AK3, ZFL-13 AK2: with a text somebody has put back should neither undo nor redo it', () => {
  const history = replacedWord();
  const since = (object: BoardObject, text: number): BoardObject => ({
    ...object,
    changedSeqs: { 'text:text': text },
  });
  const theirs = since(withContent(note, 'Till'), 12);

  history.undo(view([theirs, since(withContent(other, 'Desk'), 11)]));
  const action = history.redo(view([theirs, since(withContent(other, 'Till'), 11)]));

  expect(action).toMatchObject({ texts: [{ object: other }], keptObjects: [note] });
});
