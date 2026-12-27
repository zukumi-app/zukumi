import fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { type OpenText } from '../apply.ts';
import { limits } from '../limits.ts';
import { EMPTY_TEXT_STATE, emptyTextField, plainText, type TextField } from '../rich-text.ts';
import { boardState, entry, noteObject, richText, testId } from '../test-support/factories.ts';
import { addParagraph, eraseText, insertText, removeParagraph } from '../test-support/typing.ts';
import {
  compactText,
  followEntries,
  openTextDoc,
  readRichText,
  textFragment,
  textUpdateFrom,
  yjsTextMerger,
} from './index.ts';

vi.setConfig({ testTimeout: 60_000 });

const seed = 20_261_223;
const empty = emptyTextField(testId(1));

/** Update of someone who has opened the field and makes one change. */
function updateOf(field: TextField, change: (fragment: Y.XmlFragment, doc: Y.Doc) => void): string {
  const doc = openTextDoc(field);
  const updates: Uint8Array[] = [];
  doc.on('update', (update: Uint8Array) => updates.push(update));
  doc.transact(() => {
    change(textFragment(doc), doc);
  });
  return Y.mergeUpdates(updates).toBase64();
}

function merge(field: TextField, update: string): ReturnType<OpenText['finish']> {
  const text = yjsTextMerger.begin().open(field);
  const reason = text.add(update);
  return reason === null ? text.finish() : { ok: false, reason };
}

function merged(field: TextField, update: string): TextField {
  const result = merge(field, update);
  if (!result.ok) throw new Error(`The update was refused: ${result.reason}`);
  return result.field;
}

function written(...paragraphs: string[]): TextField {
  return merged(empty, textUpdateFrom(richText(...paragraphs), empty));
}

/** As texts were stored before, with an element of its own for every paragraph. */
function inParagraphs(...paragraphs: string[]): string {
  return updateOf(empty, (fragment) => {
    for (const [index, text] of paragraphs.entries()) {
      if (index > 0) addParagraph(fragment);
      if (text !== '') insertText(fragment, text, { paragraph: index });
    }
  });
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
  const change = (update: string, content: string, seq: number) =>
    entry(seq, testId(seq), {
      op: 'text',
      object: note.id,
      field: 'text',
      generation: empty.generation,
      update,
      content: richText(content),
      previous: seq - 1,
    });

  const { seq, objects } = followEntries(boardState([note]), [
    change(typed, 'GEHEIM', 11),
    change(erased, '', 12),
  ]);

  const field = objects.get(note.id)?.texts.text;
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

it('with an update whose base is missing should refuse it', () => {
  const typed = updateOf(empty, (fragment) => {
    insertText(fragment, 'one');
  });
  const update = updateOf({ ...empty, tail: [typed] }, (fragment) => {
    insertText(fragment, ' two', { offset: 3 });
  });

  expect(merge(empty, update)).toEqual({ ok: false, reason: 'text_base_missing' });
});

it('with a deletion of unknown text should refuse it', () => {
  const typed = updateOf(empty, (fragment) => {
    insertText(fragment, 'one');
  });
  const update = updateOf({ ...empty, tail: [typed] }, (fragment) => {
    eraseText(fragment, { length: 3 });
  });

  expect(merge(empty, update)).toEqual({ ok: false, reason: 'text_base_missing' });
});

it.each<[string, (fragment: Y.XmlFragment, doc: Y.Doc) => void]>([
  [
    'content outside the field',
    (_, doc) => {
      doc.getMap('other').set('key', 1);
    },
  ],
  [
    'an unknown node',
    (fragment) => {
      fragment.insert(0, [new Y.XmlElement('script')]);
    },
  ],
  [
    'text outside a paragraph',
    (fragment) => {
      fragment.insert(0, [new Y.XmlText('loose')]);
    },
  ],
  [
    'a nested paragraph',
    (fragment) => {
      const outer = new Y.XmlElement('paragraph');
      fragment.insert(0, [outer]);
      outer.insert(0, [new Y.XmlElement('paragraph')]);
    },
  ],
  [
    'an attribute',
    (fragment) => {
      const paragraph = new Y.XmlElement('paragraph');
      fragment.insert(0, [paragraph]);
      paragraph.setAttribute('onclick', 'alert(1)');
    },
  ],
  [
    'a text hidden in an attribute',
    (fragment) => {
      const paragraph = new Y.XmlElement('paragraph');
      fragment.insert(0, [paragraph]);
      paragraph.setAttribute('hidden', new Y.XmlText('secret') as unknown as string);
    },
  ],
  [
    'an unknown mark',
    (fragment) => {
      insertText(fragment, 'bold');
      const text = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
      text.format(0, 4, { onclick: 'alert(1)' });
    },
  ],
  [
    'a mark with a dangerous link',
    (fragment) => {
      insertText(fragment, 'link');
      const text = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
      text.format(0, 4, { link: 'javascript:alert(1)' });
    },
  ],
  [
    'an unknown kind of list',
    (fragment) => {
      const paragraph = new Y.XmlElement('paragraph');
      fragment.insert(0, [paragraph]);
      paragraph.setAttribute('list', 'roman');
    },
  ],
  [
    'an attribute of the text itself',
    (fragment) => {
      insertText(fragment, 'x');
      const text = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
      text.setAttribute('list', 'bullet');
    },
  ],
  [
    'an embedded object',
    (fragment) => {
      insertText(fragment, 'x');
      const text = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
      text.insertEmbed(0, { image: 'x' });
    },
  ],
  [
    'a null character',
    (fragment) => {
      insertText(fragment, 'a\0b');
    },
  ],
])('B19: with %s should refuse the update as invalid', (_, change) => {
  expect(merge(empty, updateOf(empty, change))).toEqual({
    ok: false,
    reason: 'invalid',
  });
});

it('B19: with half a surrogate pair in the bytes should refuse the update', () => {
  const bytes = Uint8Array.fromBase64(
    updateOf(empty, (fragment) => {
      insertText(fragment, 'abc');
    }),
  );
  // The three bytes that would stand for the single surrogate U+D800.
  bytes.set([0xed, 0xa0, 0x80], bytes.indexOf('a'.charCodeAt(0), bytes.length - 6));

  expect(merge(empty, bytes.toBase64())).toEqual({ ok: false, reason: 'invalid' });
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
  (textFragment(doc).get(0) as Y.XmlElement).insert(0, [new Y.XmlElement('paragraph')]);

  expect(() => readRichText(doc)).toThrow('Unknown node');
});

it('with exactly as many bytes as allowed should look at the update', () => {
  const update = new Uint8Array(limits.textUpdateBytes).toBase64();

  expect(merge(empty, update)).not.toMatchObject({ reason: 'limit_reached' });
});

it.each([1, 2, 3])('with %d bytes too many should refuse the update', (extra) => {
  const update = new Uint8Array(limits.textUpdateBytes + extra).toBase64();

  expect(merge(empty, update)).toEqual({ ok: false, reason: 'limit_reached' });
});

it.each([
  [limits.textCharacters, true],
  [limits.textCharacters + 1, false],
])('with %d characters should answer %s', (length, expected) => {
  const update = textUpdateFrom(richText('x'.repeat(length)), empty);

  expect(merge(empty, update).ok).toBe(expected);
});

it('with a state that has grown too large should refuse the update', () => {
  // Every element costs far more bytes than its single character. Two updates stay below the limit
  // for one, together they exceed the one for the state.
  const update = (): string =>
    updateOf(empty, (fragment) => {
      for (let index = 0; index < 1_400; index += 1) {
        const paragraph = new Y.XmlElement('paragraph');
        paragraph.insert(0, [new Y.XmlText('x')]);
        fragment.insert(0, [paragraph]);
      }
    });
  let field = empty;
  let refusal: string | null = null;
  for (let round = 0; round < 10 && refusal === null; round += 1) {
    const result = merge(field, update());
    if (result.ok) field = result.field;
    else refusal = result.reason;
  }

  expect(refusal).toBe('limit_reached');
  expect(plainText(field.content).length).toBeLessThan(limits.textCharacters);
});

it('B19: with damaged updates should never throw and never return an unreadable field', () => {
  const field = merged(empty, inParagraphs('one', 'two\nthree'));
  const update = Uint8Array.fromBase64(
    updateOf(field, (fragment) => {
      insertText(fragment, 'typed');
      addParagraph(fragment);
      eraseText(fragment, { paragraph: 1 });
    }),
  );
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.nat(update.length - 1), fc.nat(255)), { minLength: 1, maxLength: 4 }),
      (changes) => {
        const damaged = Uint8Array.from(update);
        for (const [index, byte] of changes) damaged[index] = byte;
        const result = merge(field, damaged.toBase64());
        if (!result.ok) return;
        const received = { ...field, tail: [result.update] };
        for (const reader of [result.field, received]) {
          expect(readRichText(openTextDoc(reader))).toEqual(result.field.content);
        }
      },
    ),
    { seed, numRuns: 10_000 },
  );
});

it('B19: with swapped neighbours in an update should refuse it, because readers would disagree', () => {
  const doc = new Y.Doc();
  doc.clientID = 1;
  const paragraph = new Y.XmlElement('paragraph');
  textFragment(doc).insert(0, [paragraph]);
  paragraph.insert(0, [new Y.XmlText('two')]);
  const state = Y.encodeStateAsUpdate(doc).toBase64();
  // One character of the client 2, placed after the second and before the first letter.
  const update = 'AQECAMQBAwEDAXkA';

  expect(merge({ ...empty, content: richText('two'), state }, update)).toEqual({
    ok: false,
    reason: 'invalid',
  });
});

it('B19: with random bytes should never throw', () => {
  fc.assert(
    fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
      expect(merge(empty, bytes.toBase64())).toHaveProperty('ok');
    }),
    { seed, numRuns: 5_000 },
  );
});

it('with a string that is not Base64 should refuse it as invalid', () => {
  expect(merge(empty, '###')).toEqual({ ok: false, reason: 'invalid' });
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
