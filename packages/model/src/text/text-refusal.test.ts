import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { limits } from '../limits.ts';
import { emptyTextField, plainText } from '../rich-text.ts';
import { richText, testId } from '../test-support/factories.ts';
import { inParagraphs, merge, merged, updateOf } from '../test-support/text-merging.ts';
import { firstText } from '../test-support/text-nodes.ts';
import { addParagraph, eraseText, insertText } from '../test-support/typing.ts';
import { fragmentName } from './document.ts';
import { openTextDoc, readRichText, textFragment, textUpdateFrom } from './index.ts';

vi.setConfig({ testTimeout: 60_000 });

const seed = 20_261_223;
const empty = emptyTextField(testId(1));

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
    (_case, doc) => {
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
    (_fragment, doc) => {
      // A fragment takes only attributes that are strings, but an update can contain any value.
      const other = new Y.Doc();
      const paragraph = new Y.XmlElement<{ hidden: Y.XmlText }>('paragraph');
      other.getArray<typeof paragraph>(fragmentName).push([paragraph]);
      paragraph.setAttribute('hidden', new Y.XmlText('secret'));
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    },
  ],
  [
    'an unknown mark',
    (fragment) => {
      insertText(fragment, 'bold');
      const text = firstText(fragment);
      text.format(0, 4, { onclick: 'alert(1)' });
    },
  ],
  [
    'a mark with a dangerous link',
    (fragment) => {
      insertText(fragment, 'link');
      const text = firstText(fragment);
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
      const text = firstText(fragment);
      text.setAttribute('list', 'bullet');
    },
  ],
  [
    'an embedded object',
    (fragment) => {
      insertText(fragment, 'x');
      const text = firstText(fragment);
      text.insertEmbed(0, { image: 'x' });
    },
  ],
  [
    'a null character',
    (fragment) => {
      insertText(fragment, 'a\0b');
    },
  ],
])('B19: with %s should refuse the update as invalid', (_case, change) => {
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

it('B19: with damaged updates should never throw and never return an unreadable field', async () => {
  const field = merged(empty, inParagraphs('one', 'two\nthree'));
  const update = Uint8Array.fromBase64(
    updateOf(field, (fragment) => {
      insertText(fragment, 'typed');
      addParagraph(fragment);
      eraseText(fragment, { paragraph: 1 });
    }),
  );
  await fc.assert(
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

it('B19: with random bytes should never throw', async () => {
  await fc.assert(
    fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
      expect(merge(empty, bytes.toBase64())).toHaveProperty('ok');
    }),
    { seed, numRuns: 5_000 },
  );
});

it('with a string that is not Base64 should refuse it as invalid', () => {
  expect(merge(empty, '###')).toEqual({ ok: false, reason: 'invalid' });
});
