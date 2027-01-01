import { expect, it } from 'vitest';
import type { BoardObject } from '../objects.ts';
import type { EntryOperation, Overruled, SentOperation } from '../operations.ts';
import { emptyTextField } from '../rich-text.ts';
import {
  accepted,
  board,
  clientWith,
  first,
  foreign,
  note,
  other,
  ownText,
  queued,
  receiveResults,
  rejected,
  second,
  setX,
  text,
  third,
} from '../test-support/board-client.ts';
import { entry, noteObject, richText, transaction } from '../test-support/factories.ts';
import { createBoardClient } from './index.ts';
import { joinParts } from './queue.ts';

it('with several overruled changes of one object should report it once', () => {
  const client = clientWith();
  for (const id of [first, second]) client.submit(transaction(id, setX(1)), [], true);
  client.receive({ type: 'entries', entries: [entry(11, first), entry(12, second)] });

  const outcome = receiveResults(
    client,
    accepted(first, 11, [{ object: note, props: ['x'], cause: 'changed' }]),
    accepted(second, 12, [{ object: note, props: ['x', 'y'], cause: 'changed' }]),
  );

  expect(outcome.overruled).toEqual([{ object: note, props: ['x', 'y'], cause: 'changed' }]);
});

it('with a whole object overruled as well should report the whole object', () => {
  const client = clientWith();
  for (const id of [first, second]) client.submit(transaction(id, setX(1)), [], true);
  client.receive({ type: 'entries', entries: [entry(11, first), entry(12, second)] });

  const outcome = receiveResults(
    client,
    accepted(first, 11, [{ object: note, props: ['x'], cause: 'changed' }]),
    accepted(second, 12, [{ object: note, cause: 'changed' }]),
  );

  expect(outcome.overruled).toEqual([{ object: note, cause: 'changed' }]);
});

it('with a rejected text should keep the newest own text and drop what builds on it', () => {
  const client = clientWith(board(), 77);
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.nextBatch();
  client.submit(transaction(second, text('two')), [ownText('ab')], true);
  client.submit(transaction(third, text('three'), setX(4)), [ownText('abc')], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toEqual([{ ...ownText('abc'), cause: 'invalid', at: 77 }]);
  expect(outcome.settled.map(({ transaction: { id } }) => id)).toEqual([first, second]);
  expect(outcome.rejected).toEqual([rejected(first)]);
  expect(outcome.requeued).toMatchObject([
    { transaction: { id: third, operations: [setX(4)] }, texts: [] },
  ]);
  expect(client.get(note)).toMatchObject({
    props: { x: 4 },
    texts: { text: { content: richText('') } },
  });
});

it('ZUS-05 AK2: with a typing mistake corrected before the refusal should keep only the corrected text', () => {
  const client = clientWith(board(), 77);
  const basis = 'first paragraph';
  client.submit(transaction(first, text('one')), [{ ...ownText('Helo'), basis }], true);
  client.submit(transaction(second, text('two')), [{ ...ownText('Hello'), basis }], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toEqual([{ ...ownText('Hello'), basis, cause: 'invalid', at: 77 }]);
});

it('ZUS-05 AK2: with the text replaced by someone else between two own changes should keep both', () => {
  const client = clientWith();
  const before = { ...ownText('My idea'), basis: 'first paragraph' };
  const after = { ...ownText('Their text, my answer'), basis: 'second paragraph' };
  client.submit(transaction(first, text('one')), [before], true);
  client.submit(transaction(second, text('two')), [after], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toMatchObject([before, after]);
});

it('ZUS-05 AK2: with the field replaced before the own text is refused should name the object to whoever writes in it', () => {
  // Its text has a new origin, as after a version was brought back.
  const replaced: BoardObject = { ...noteObject(note), texts: { text: emptyTextField(other) } };
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('My idea')], true);
  const operation: EntryOperation = { op: 'replace', object: replaced, previous: 1 };
  client.receive({ type: 'entries', entries: [entry(11, foreign, operation)] });
  const overruled: Overruled[] = [{ object: note, field: 'text', cause: 'text_replaced' }];

  const outcome = receiveResults(client, accepted(first, 11, overruled));

  expect(outcome.keptTexts).toMatchObject([ownText('My idea')]);
  expect(outcome.changed).toEqual(new Set([note]));
});

it('ZUS-05 AK2: with later text in what has taken the place of the refused one should still send it', () => {
  const client = clientWith();
  const later: SentOperation = {
    ...{ op: 'text', object: note, field: 'text', update: 'dHdv' },
    generation: other,
  };
  client.submit(transaction(first, text('one')), [ownText('My idea')], true);
  client.submit(transaction(second, later), [ownText('My answer')], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toMatchObject([ownText('My idea')]);
  expect(client.pending).toMatchObject([
    { transaction: { id: second, operations: [later] }, texts: [ownText('My answer')] },
  ]);
});

it('ZUS-05 AK2: with different text from two closed tabs should keep both after a refusal', () => {
  const basis = 'first paragraph';
  const mine = {
    ...queued(transaction(first, text('one'))),
    texts: [{ ...ownText('Tea'), basis }],
  };
  const later = {
    ...queued(transaction(second, text('two'))),
    texts: [{ ...ownText('Coffee'), basis }],
  };
  const client = createBoardClient({ now: () => 0 });
  client.load(board(), joinParts([[mine], [later]]).flat());
  client.nextBatch();

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts.map(({ content }) => content)).toEqual([
    richText('Tea'),
    richText('Coffee'),
  ]);
});

it('ZUS-05 AK2: with a mistake corrected in the only closed tab should keep only the corrected text', () => {
  const basis = 'first paragraph';
  const typed = {
    ...queued(transaction(first, text('one'))),
    texts: [{ ...ownText('Helo'), basis }],
  };
  const corrected = {
    ...queued(transaction(second, text('two'))),
    texts: [{ ...ownText('Hello'), basis }],
  };
  const client = createBoardClient({ now: () => 0 });
  client.load(board(), joinParts([[typed, corrected], []]).flat());
  client.nextBatch();

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts.map(({ content }) => content)).toEqual([richText('Hello')]);
});

it('with everything deleted before the refusal should keep nothing', () => {
  const client = clientWith();
  const basis = 'first paragraph';
  client.submit(transaction(first, text('one')), [{ ...ownText('Helo'), basis }], true);
  client.submit(transaction(second, text('two')), [{ ...ownText(''), basis }], true);

  expect(receiveResults(client, rejected(first)).keptTexts).toEqual([]);
});

it('with later text already sent should keep the own text only once', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.submit(transaction(second, text('two')), [ownText('ab')], true);
  client.nextBatch();

  const outcomes = [
    receiveResults(client, rejected(first)),
    receiveResults(client, rejected(second)),
  ];

  expect(outcomes.map(({ keptTexts }) => keptTexts.length)).toEqual([1, 0]);
  expect(outcomes[0]?.requeued).toMatchObject([{ transaction: { id: second }, texts: [] }]);
});

it('with both results in one message should give up the later text only once', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.submit(transaction(second, text('two')), [ownText('ab')], true);

  const outcome = receiveResults(client, rejected(first), rejected(second));

  expect(outcome.settled).toHaveLength(2);
  expect(outcome.keptTexts).toHaveLength(1);
});

it('with a rejected text should leave text in other objects waiting', () => {
  const client = clientWith(board([noteObject(note), noteObject(other)]));
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.submit(transaction(second, text('two', other)), [ownText('b', other)], true);

  receiveResults(client, rejected(first));

  expect(client.get(other)?.texts['text']?.content).toEqual(richText('b'));
});

it('with a rejected text that is empty should keep nothing', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('')], true);

  expect(receiveResults(client, rejected(first)).keptTexts).toEqual([]);
});
