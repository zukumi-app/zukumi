import { expect, it } from 'vitest';
import * as Y from 'yjs';
import type { Base64, Id } from '../base.ts';
import { emptyTextField, plainText, type RichText, type TextField } from '../rich-text.ts';
import {
  alice,
  bob,
  createNote,
  idSource,
  person,
  richText,
  testId,
} from '../test-support/factories.ts';
import { Tab } from '../test-support/tab.ts';
import { insertText } from '../test-support/typing.ts';
import { createSimulation } from '../testing.ts';
import { recorded } from './document.ts';
import { newTextField, openTextDoc, textFragment, textUpdateFrom, yjsTextMerger } from './index.ts';

const note = testId(1);
const session = 77;

/** Merges one update into the field. Returns the reason if that is refused. */
function merged(field: TextField, update: Base64): TextField | string {
  const text = yjsTextMerger.begin().open(field);
  const reason = text.add(update);
  if (reason !== null) return reason;
  const result = text.finish();
  return result.ok ? result.field : result.reason;
}

/** Update that claims characters of other people as deleted. */
function gaps(length: number, ...places: { client: number; clock: number }[]): Base64 {
  const varint = (value: number): number[] =>
    value > 127 ? [128 | (value & 127), ...varint(Math.floor(value / 128))] : [value];
  return Uint8Array.from([
    places.length,
    ...places.flatMap(({ client, clock }) => [
      1,
      ...varint(client),
      ...varint(clock),
      0,
      ...varint(length),
    ]),
    0,
  ]).toBase64();
}

/** Somebody who has written one word and goes on. */
function writing(): { field: TextField; clock: number; next: Base64; later: Base64 } {
  const doc = openTextDoc(emptyTextField(note));
  doc.clientID = session;
  const updates: Base64[] = [];
  doc.on('update', (update: Uint8Array) => {
    updates.push(update.toBase64());
  });
  insertText(textFragment(doc), 'one');
  const clock = Y.getState(doc.store, session);
  insertText(textFragment(doc), ' two', { offset: 3 });
  insertText(textFragment(doc), '!', { offset: 7 });
  const [first = '', next = '', later = ''] = updates;
  const field = merged(emptyTextField(note), first);
  return { field: accepted(field), clock, next, later };
}

function accepted(result: TextField | string): TextField {
  if (typeof result === 'string') throw new Error(`The update was refused: ${result}`);
  return result;
}

it.each([1, 1_000])(
  'ZUS-05: with %d characters claimed in the session of someone who writes should refuse their next ones aloud',
  (length) => {
    const { field, clock, next } = writing();
    const damaged = accepted(merged(field, gaps(length, { client: session, clock })));

    const result = merged(damaged, next);

    expect(result).toBe('text_base_missing');
  },
);

it('ZUS-05: with characters the text already has should refuse them instead of dropping them', () => {
  const { field, next } = writing();
  const complete = accepted(merged(field, next));

  expect(merged(complete, next)).toBe('text_base_missing');
});

it('ZUS-05: with writing on after a refusal should refuse that as well instead of dropping it', () => {
  const { field, clock, next, later } = writing();
  // The gap ends exactly where the characters after the refused ones begin.
  const damaged = accepted(merged(field, gaps(' two'.length, { client: session, clock })));

  expect([merged(damaged, next), merged(damaged, later)]).toEqual([
    'text_base_missing',
    'text_base_missing',
  ]);
});

it('ZUS-05: with the whole text replaced meanwhile should refuse characters written into the old one', () => {
  const { field, next } = writing();
  const replaced = accepted(merged(field, textUpdateFrom(richText('new'), field)));

  expect(merged(replaced, next)).toBe('text_base_missing');
});

it('ZUS-05: with the paragraph deleted meanwhile should refuse characters written into it', () => {
  const { field, next } = writing();
  const doc = openTextDoc(field);
  let deletion = '';
  doc.on('update', (update: Uint8Array) => {
    deletion = update.toBase64();
  });
  textFragment(doc).delete(0, 1);

  expect(merged(accepted(merged(field, deletion)), next)).toBe('text_base_missing');
});

it('with gaps in the sessions of several people should refuse the update', () => {
  const update = gaps(1, { client: session, clock: 0 }, { client: session + 1, clock: 0 });

  expect(merged(emptyTextField(note), update)).toBe('invalid');
});

/** Two people who both see a note with one word, written by the first of them. */
function twoPeople(): { writer: Tab; other: Tab; exchange: () => void; field: () => TextField } {
  const options = { newId: idSource(), now: () => 0 };
  const board = createSimulation(options);
  const open = (account: Id): Tab => {
    const tab = new Tab({ board, person: person({ account }), ...options });
    tab.connect(0);
    return tab;
  };
  const [writer, other] = [open(alice), open(bob)];
  const isBusy = (tab: Tab): boolean =>
    (tab.connection?.deliverToServer() ?? false) || tab.receive();
  const exchange = (): void => {
    while ([writer, other].some(isBusy));
  };
  writer.perform([createNote(note)]);
  exchange();
  write(writer, 'one', 0);
  exchange();
  const field = (): TextField =>
    board.state.objects.get(note)?.texts['text'] ?? emptyTextField(note);
  return { writer, other, exchange, field };
}

function write(tab: Tab, text: string, offset: number): void {
  tab.edit(note, (fragment) => {
    insertText(fragment, text, { offset });
  });
}

function send(tab: Tab, update: Base64): void {
  tab.submit([{ op: 'text', object: note, field: 'text', generation: note, update }]);
  while (tab.connection?.deliverToServer() === true);
}

function keptBy(tab: Tab): string[] {
  return tab.keptTexts.map(({ content }) => plainText(content));
}

it('ZUS-05: with a prepared gap from someone else should give the own text back', () => {
  const { writer, other, exchange, field } = twoPeople();
  const { store } = openTextDoc(field());
  const client = Math.max(...store.clients.keys());
  send(other, gaps(1_000, { client, clock: Y.getState(store, client) }));

  write(writer, ' two', 3);
  exchange();

  expect(keptBy(writer)).toEqual(['one two']);
});

it('ZUS-05: with the whole text replaced by someone else should give the own text back', () => {
  const { writer, other, exchange, field } = twoPeople();
  send(other, textUpdateFrom(richText('new'), field()));

  write(writer, ' two', 3);
  exchange();

  expect(keptBy(writer)).toEqual(['one two']);
  expect(plainText(field().content)).toBe('new');
});

it('ZUS-04 AK3: with an answer lost on the way should take the repeated text for the same one', () => {
  const { writer, exchange, field } = twoPeople();
  write(writer, ' two', 3);
  while (writer.connection?.deliverToServer() === true);
  writer.loseConnection();

  writer.connect(1);
  exchange();

  expect(plainText(field().content)).toBe('one two');
  expect(writer.settled.at(-1)?.result.status).toBe('accepted');
  expect(keptBy(writer)).toEqual([]);
});

it('OBJ-12: with a saved link no browser understands should still let people write', () => {
  const mark = { type: 'link', attrs: { href: 'https://a:99999' } } as const;
  const content: RichText = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Plan', marks: [mark] }] }],
  };
  const field = newTextField(note, content);
  const doc = openTextDoc(field);
  const update = recorded(doc, () => {
    insertText(textFragment(doc), '!', { offset: 4 });
  });

  expect(plainText(accepted(merged(field, update)).content)).toBe('Plan!');
});

/** An older text whose lines are paragraphs of their own. */
function twoParagraphs(): TextField {
  const doc = openTextDoc(emptyTextField(note));
  const update = recorded(doc, () => {
    insertText(textFragment(doc), 'one');
    const [second, text] = [new Y.XmlElement('paragraph'), new Y.XmlText()];
    textFragment(doc).push([second]);
    second.insert(0, [text]);
    text.insert(0, 'two');
  });
  return accepted(merged(emptyTextField(note), update));
}

/** Joins the paragraphs the way a field does, which has to copy the characters of the second one. */
function joining(field: TextField): Base64 {
  const doc = openTextDoc(field);
  return recorded(doc, () => {
    doc.transact(() => {
      textFragment(doc).delete(1, 1);
      insertText(textFragment(doc), 'two', { offset: 3 });
    });
  });
}

function writingInSecond(field: TextField): Base64 {
  const doc = openTextDoc(field);
  return recorded(doc, () => {
    insertText(textFragment(doc), '!', { paragraph: 1, offset: 3 });
  });
}

it('OBJ-01 AK4: with older paragraphs joined should have their text once', () => {
  const field = twoParagraphs();

  expect(plainText(accepted(merged(field, joining(field))).content)).toBe('onetwo');
});

it('OBJ-01 AK4: with something written meanwhile into an older paragraph should refuse to take it away', () => {
  const field = twoParagraphs();
  const written = accepted(merged(field, writingInSecond(field)));

  expect(merged(written, joining(field))).toBe('text_base_missing');
  expect(plainText(accepted(merged(written, joining(written))).content)).toBe('onetwo');
});

it('ZUS-05: with a character deleted by two people should take both', () => {
  const field = accepted(
    merged(emptyTextField(note), textUpdateFrom(richText('ab'), emptyTextField(note))),
  );
  const deleting = (): Base64 => {
    const doc = openTextDoc(field);
    return recorded(doc, () => {
      const paragraph = textFragment(doc).get(0);
      const text = paragraph instanceof Y.XmlElement ? paragraph.get(0) : null;
      if (text instanceof Y.XmlText) text.delete(0, 1);
    });
  };

  const once = accepted(merged(field, deleting()));

  expect(plainText(accepted(merged(once, deleting())).content)).toBe('b');
});

it('with the whole text replaced should do so whatever others have written meanwhile', () => {
  const field = twoParagraphs();
  const written = accepted(merged(field, writingInSecond(field)));

  const replaced = accepted(merged(written, textUpdateFrom(richText('new'), field)));

  expect(plainText(replaced.content)).toBe('new');
});
