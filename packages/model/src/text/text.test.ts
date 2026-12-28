import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { limits } from '../limits.ts';
import type { Entry } from '../operations.ts';
import { EMPTY_TEXT_STATE, emptyTextField, plainText, type TextField } from '../rich-text.ts';
import { boardState, entry, noteObject, richText, testId } from '../test-support/factories.ts';
import { inParagraphs, merge, merged, updateOf } from '../test-support/text-merging.ts';
import { firstParagraph } from '../test-support/text-nodes.ts';
import { eraseText, insertText, removeParagraph } from '../test-support/typing.ts';
import {
  compactText,
  followEntries,
  openTextDoc,
  readRichText,
  textFragment,
  textUpdateFrom,
} from './index.ts';

vi.setConfig({ testTimeout: 60_000 });

const empty = emptyTextField(testId(1));

function written(...paragraphs: string[]): TextField {
  return merged(empty, textUpdateFrom(richText(...paragraphs), empty));
}

function decoded(base64: string): string {
  return new TextDecoder().decode(Uint8Array.fromBase64(base64));
}

it('with the fixed empty state should contain exactly one empty paragraph', () => {
  const doc = openTextDoc(empty);

  expect(textFragment(doc).toArray().map(String)).toEqual(['<paragraph></paragraph>']);
  expect(readRichText(doc)).toEqual(empty.content);
  expect(Y.encodeStateAsUpdate(doc).toBase64()).toBe(EMPTY_TEXT_STATE);
});

it('with a text of several paragraphs should read the same text again', () => {
  const content = richText('Kasse schließen', '', 'Zażółć 👩‍👩‍👧 مرحبا');

  const field = merged(empty, textUpdateFrom(content, empty));

  expect(field.content).toEqual(content);
  expect(readRichText(openTextDoc(field))).toEqual(content);
});

it('with a new text for a filled field should replace it as a whole', () => {
  const field = written('old', 'older');

  expect(merged(field, textUpdateFrom(richText('new'), field)).content).toEqual(richText('new'));
});

it('OBJ-01 AK4: with two people in an empty text should keep the characters of both', () => {
  const first = updateOf(empty, (fragment) => {
    insertText(fragment, 'one');
  });
  const second = updateOf(empty, (fragment) => {
    insertText(fragment, 'two');
  });

  const text = plainText(merged(merged(empty, first), second).content);

  expect(['onetwo', 'twoone']).toContain(text);
});

it('with updates in another order should lead to the same text', () => {
  const field = written('middle');
  const before = updateOf(field, (fragment) => {
    insertText(fragment, 'left ');
  });
  const after = updateOf(field, (fragment) => {
    insertText(fragment, ' right', { offset: 6 });
  });

  const oneWay = merged(merged(field, before), after);
  const otherWay = merged(merged(field, after), before);

  expect(oneWay.content).toEqual(otherWay.content);
  expect(oneWay.content).toEqual(richText('left middle right'));
});

it('with both paragraphs deleted by different people should distribute a new empty one', () => {
  const field = merged(empty, inParagraphs('one', 'two'));
  const first = updateOf(field, (fragment) => {
    removeParagraph(fragment, 0);
  });
  const second = updateOf(field, (fragment) => {
    removeParagraph(fragment, 1);
  });
  const receiver = openTextDoc(field);

  const once = merge(field, first);
  const twice = once.ok ? merge(once.field, second) : once;

  expect(once.ok && twice.ok).toBe(true);
  if (!once.ok || !twice.ok) return;
  for (const { update } of [once, twice]) Y.applyUpdate(receiver, Uint8Array.fromBase64(update));
  expect(twice.field.content).toEqual(richText(''));
  expect(textFragment(receiver)).toHaveLength(1);
});

it('with no paragraph left should read one empty paragraph', () => {
  const doc = openTextDoc(empty);
  textFragment(doc).delete(0, 1);

  expect(readRichText(doc)).toEqual(richText(''));
});

it('B17: with text deleted by a later update should not leave it in the state', () => {
  const field = written('GEHEIM');
  const erased = updateOf(field, (fragment) => {
    eraseText(fragment, { length: 6 });
  });

  expect(decoded(field.state)).toContain('GEHEIM');
  expect(decoded(merged(field, erased).state)).not.toContain('GEHEIM');
});

it('B17: with text typed and deleted in one update should not leave it in the state', () => {
  const doc = new Y.Doc({ gc: false });
  Y.applyUpdate(doc, Uint8Array.fromBase64(EMPTY_TEXT_STATE));
  insertText(textFragment(doc), 'GEHEIM');
  eraseText(textFragment(doc), { length: 6 });
  const update = Y.encodeStateAsUpdate(doc).toBase64();

  const { state } = merged(empty, update);

  expect(decoded(update)).toContain('GEHEIM');
  expect(decoded(state)).not.toContain('GEHEIM');
});

it('B17: with text typed and deleted in one update should not pass it on', () => {
  const doc = new Y.Doc({ gc: false });
  Y.applyUpdate(doc, Uint8Array.fromBase64(EMPTY_TEXT_STATE));
  insertText(textFragment(doc), 'GEHEIM');
  eraseText(textFragment(doc), { length: 6 });

  const result = merge(empty, Y.encodeStateAsUpdate(doc).toBase64());

  expect(result.ok && decoded(result.update)).not.toContain('GEHEIM');
});

it('B17: with a tail should fold it into the state without deleted text', () => {
  const typed = updateOf(empty, (fragment) => {
    insertText(fragment, 'GEHEIM');
  });
  const field = merged(empty, typed);
  const erased = updateOf(field, (fragment) => {
    eraseText(fragment, { length: 6 });
  });

  const compact = compactText({ ...empty, content: richText(''), tail: [typed, erased] });

  expect(compact).toEqual(merged(field, erased));
  expect(compact).not.toHaveProperty('tail');
});

it('B17: with entries of someone who typed and deleted should not keep the characters', () => {
  const note = noteObject(testId(1));
  const typed = updateOf(empty, (fragment) => {
    insertText(fragment, 'GEHEIM');
  });
  const erased = updateOf(merged(empty, typed), (fragment) => {
    eraseText(fragment, { length: 6 });
  });
  const change = (update: string, content: string, position: number): Entry =>
    entry(position, testId(position), {
      op: 'text',
      object: note.id,
      field: 'text',
      generation: empty.generation,
      update,
      content: richText(content),
      previous: position - 1,
    });

  const { seq, objects } = followEntries(boardState([note]), [
    change(typed, 'GEHEIM', 11),
    change(erased, '', 12),
  ]);

  const field = objects.get(note.id)?.texts['text'];
  expect(seq).toBe(12);
  expect(field).not.toHaveProperty('tail');
  expect(decoded(field?.state ?? '')).toContain('paragraph');
  expect(decoded(field?.state ?? '')).not.toContain('GEHEIM');
});

it('with entries of an object that is gone afterwards should follow them all the same', () => {
  const note = noteObject(testId(1));
  const update = updateOf(empty, (fragment) => {
    insertText(fragment, 'x');
  });

  const { objects } = followEntries(boardState([note]), [
    entry(11, testId(11), {
      op: 'text',
      object: note.id,
      field: 'text',
      generation: empty.generation,
      update,
      content: richText('x'),
      previous: 1,
    }),
    entry(12, testId(12), { op: 'delete', object: note.id }),
  ]);

  expect(objects.size).toBe(0);
});

it('with a gap between the entries should throw', () => {
  expect(() => followEntries(boardState(), [entry(12, testId(12))])).toThrow('do not follow');
});

it('with no tail should return the field as it is', () => {
  expect(compactText(empty)).toBe(empty);
});

it('with a tail should merge an update on top of it', () => {
  const typed = updateOf(empty, (fragment) => {
    insertText(fragment, 'one');
  });
  const field = { ...empty, tail: [typed] };
  const more = updateOf(field, (fragment) => {
    insertText(fragment, ' two', { offset: 3 });
  });

  expect(merged(field, more)).toMatchObject({ content: richText('one two') });
});

it('with text typed between the halves of an emoji should keep the text storable', () => {
  const field = written('😀');
  const update = updateOf(field, (fragment) => {
    insertText(fragment, 'x', { offset: 1 });
  });

  expect(plainText(merged(field, update).content).isWellFormed()).toBe(true);
});

it('with unknown nodes in an open document should throw while reading', () => {
  const doc = openTextDoc(empty);
  textFragment(doc).insert(0, [new Y.XmlElement('script')]);

  expect(() => readRichText(doc)).toThrow('Unknown node');
});

it('with something else than text in a paragraph should throw while reading', () => {
  const doc = openTextDoc(empty);
  firstParagraph(textFragment(doc)).insert(0, [new Y.XmlElement('paragraph')]);

  expect(() => readRichText(doc)).toThrow('Unknown node');
});

it('OBJ-01 AK4: with an older text in several paragraphs should read them and line breaks alike', () => {
  const field = merged(empty, inParagraphs('one', '', 'two\n\nthree'));

  expect(field.content).toEqual(richText('one', '', 'two', '', 'three'));
  expect(readRichText(openTextDoc(field))).toEqual(field.content);
});

it('OBJ-01 AK4: with a new text of several lines should store the breaks as characters', () => {
  const field = written('one', '', 'two');

  const [paragraph, ...others] = textFragment(openTextDoc(field)).toArray();

  expect(paragraph?.toJSON()).toBe('<paragraph>one\n\ntwo</paragraph>');
  expect(others).toEqual([]);
});

it('OBJ-01 AK4: with a line joined while someone else writes in it should keep the writing', () => {
  const field = written('one', 'two');
  const joined = updateOf(field, (fragment) => {
    eraseText(fragment, { offset: 3 });
  });
  const typed = updateOf(field, (fragment) => {
    insertText(fragment, '!', { offset: 7 });
  });

  const text = merged(merged(field, joined), typed);

  expect(text.content).toEqual(richText('onetwo!'));
});

it('OBJ-01 AK4: with two people splitting one line should not double the rest', () => {
  const field = written('one two');
  const [first = '', second = ''] = [3, 5].map((offset) =>
    updateOf(field, (fragment) => {
      insertText(fragment, '\n', { offset });
    }),
  );

  const text = merged(merged(field, first), second);

  expect(text.content).toEqual(richText('one', ' t', 'wo'));
});

it('with line breaks should count them against the length of the text', () => {
  const line = 'x'.repeat(limits.textCharacters / 2);

  expect(merge(empty, textUpdateFrom(richText(line.slice(1), line), empty)).ok).toBe(true);
  expect(merge(empty, textUpdateFrom(richText(line, line), empty))).toEqual({
    ok: false,
    reason: 'limit_reached',
  });
});
