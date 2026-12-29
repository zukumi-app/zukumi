import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { limits } from '../limits.ts';
import {
  emptyTextField,
  plainText,
  richTextSchema,
  type Mark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
  type TextField,
} from '../rich-text.ts';
import { testId } from '../test-support/factories.ts';
import { anyText, looksOf } from '../test-support/formatted.ts';
import { firstParagraph, firstText } from '../test-support/text-nodes.ts';
import { paragraphName, runsOf, setAttributes } from './document.ts';
import {
  applyTextUpdate,
  attributesOfParagraph,
  checkedUpdate,
  compactText,
  newTextField,
  openTextDoc,
  readRichText,
  textFragment,
  textUpdateFrom,
  yjsTextMerger,
  type TextAttributes,
} from './index.ts';

vi.setConfig({ testTimeout: 60_000 });

const seed = 20_261_223;
const empty = emptyTextField(testId(1));

function merge(field: TextField, update: string): { field: TextField; update: string } | string {
  const text = yjsTextMerger.begin().open(field);
  const reason = text.add(update);
  if (reason !== null) return reason;
  const result = text.finish();
  return result.ok ? result : result.reason;
}

function merged(field: TextField, ...updates: string[]): TextField {
  return updates.reduce((current, update) => {
    const result = merge(current, update);
    if (typeof result === 'string') throw new Error(`The update was refused: ${result}`);
    return result.field;
  }, field);
}

function written(...content: Paragraph[]): TextField {
  return merged(empty, textUpdateFrom({ type: 'doc', content }, empty));
}

function paragraph(text: string, attrs?: ParagraphAttrs, ...marks: Mark[]): Paragraph {
  return {
    type: 'paragraph',
    ...(attrs !== undefined && { attrs }),
    ...(text !== '' && {
      content: [{ type: 'text', text, ...(marks.length > 0 && { marks }) }],
    }),
  };
}

/** Update of one person who has the text of the field open. */
function changed(
  field: TextField,
  change: (text: Y.XmlText, element: Y.XmlElement) => void,
): string {
  const doc = openTextDoc(field);
  let changes = Y.encodeStateAsUpdate(new Y.Doc());
  doc.on('update', (update: Uint8Array) => {
    changes = update;
  });
  doc.transact(() => {
    const fragment = textFragment(doc);
    change(firstText(fragment), firstParagraph(fragment));
  });
  return changes.toBase64();
}

const bullet: ParagraphAttrs = { list: 'bullet', level: 0 };
const open: ParagraphAttrs = { list: 'check', level: 0, checked: false };
const done: ParagraphAttrs = { list: 'check', level: 0, checked: true };
const bold: Mark = { type: 'bold' };
const link: Mark = { type: 'link', attrs: { href: 'https://example.com/' } };

it('OBJ-01 AK3: with any text of marks and lists should read the same again', async () => {
  await fc.assert(
    fc.property(anyText, (content) => {
      const field = written(...content.content);

      expect(looksOf(field.content)).toEqual(looksOf(content));
      expect(plainText(field.content)).toBe(plainText(content));
      expect(richTextSchema.parse(field.content)).toEqual(field.content);
    }),
    { seed, numRuns: 500 },
  );
});

/** Adds every run on its own, behind the one before. */
function writtenInPieces(content: RichText): RichText {
  const doc = new Y.Doc();
  const [element, text] = [new Y.XmlElement(paragraphName), new Y.XmlText()];
  textFragment(doc).insert(0, [element]);
  element.insert(0, [text]);
  setAttributes(element, attributesOfParagraph(content.content[0] ?? {}));
  for (const { insert, attributes } of runsOf(content)) {
    text.insert(text.length, insert, attributes);
  }
  return readRichText(doc);
}

it('OBJ-01 AK3: with marks, colours, links and lists over several paragraphs should read as if added piece by piece', async () => {
  await fc.assert(
    fc.property(anyText, (content) => {
      const doc = openTextDoc({ ...empty, tail: [textUpdateFrom(content, empty)] });

      expect(readRichText(doc)).toEqual(writtenInPieces(content));
    }),
    { seed, numRuns: 500 },
  );
});

it('OBJ-01 AK4: with two people marking overlapping parts at once should keep both looks', () => {
  const field = written(paragraph('one two three'));
  const [first, second] = [
    changed(field, (text) => {
      text.format(0, 7, { link: 'https://example.com/', color: 'brick' });
    }),
    changed(field, (text) => {
      text.format(4, 9, { color: 'blue', bold: true });
    }),
  ];

  const results = [merged(field, first, second), merged(field, second, first)];

  expect(results[0]?.content).toEqual(results[1]?.content);
  const nodes = results[0]?.content.content[0]?.content ?? [];
  const linked = nodes.filter(({ marks }) => marks?.some(({ type }) => type === 'link') === true);
  expect(linked.map(({ text }) => text).join('')).toBe('one two');
  const strong = nodes.filter(({ marks }) => marks?.some(({ type }) => type === 'bold') === true);
  expect(strong.map(({ text }) => text).join('')).toBe('two three');
});

it('OBJ-01 AK3: with a new line in a list should begin another item of it', () => {
  const field = written(paragraph('milk', bullet));

  const update = changed(field, (text) => {
    text.insert(4, '\n', attributesOfParagraph({ attrs: bullet }));
    text.insert(5, 'bread', {});
  });

  expect(merged(field, update).content.content).toEqual([
    paragraph('milk', bullet),
    paragraph('bread', bullet),
  ]);
});

it('OBJ-01 AK3: with an item joined to the one before should belong to that one', () => {
  const field = written(paragraph('milk'), paragraph('bread', bullet));

  const update = changed(field, (text) => {
    text.delete(4, 1);
  });

  expect(merged(field, update).content.content).toEqual([paragraph('milkbread')]);
});

it('OBJ-01 AK4: with an item indented while someone else writes in it should keep both', () => {
  const field = written(paragraph('milk'), paragraph('bread', bullet));
  const indented = changed(field, (text) => {
    text.format(4, 1, { level: 1 });
  });
  const typed = changed(field, (text) => {
    text.insert(10, '!', {});
  });

  expect(merged(field, indented, typed).content.content[1]).toEqual(
    paragraph('bread!', { list: 'bullet', level: 1 }),
  );
});

it('with a direction chosen while someone else writes in the paragraph should keep both', () => {
  const field = written(paragraph('milk'), paragraph('خبز bread', bullet));
  const directed = changed(field, (text) => {
    text.format(4, 1, { direction: 'ltr' });
  });
  const typed = changed(field, (text) => {
    text.insert(14, '!', {});
  });

  const { content } = merged(field, directed, typed).content;

  expect(content).toEqual([
    paragraph('milk'),
    { ...paragraph('خبز bread!', bullet), direction: 'ltr' },
  ]);
});

it('with a direction nobody knows should refuse to read the text', () => {
  const field = written(paragraph('one'), paragraph('two'));
  const update = changed(field, (text) => {
    text.format(3, 1, { direction: 'up' });
  });

  expect(() => merged(field, update)).toThrow();
});

it.each<[string, TextAttributes, ParagraphAttrs | undefined]>([
  ['a level without a list', { level: 2 }, undefined],
  ['a tick without a list', { checked: true }, undefined],
  ['a tick on a bullet', { list: 'bullet', checked: true }, bullet],
  ['a check list without a tick', { list: 'check' }, open],
])('OBJ-01 AK3: with %s should read only what makes sense', (_case, attributes, attrs) => {
  const field = written(paragraph('one'), paragraph('two'));

  const update = changed(field, (text) => {
    text.format(3, 1, attributes);
  });

  expect(merged(field, update).content.content[1]).toEqual(paragraph('two', attrs));
});

it('with a mark on a line break and a list on letters should ignore both', () => {
  const field = written(paragraph('one'), paragraph('two'));

  const update = changed(field, (text) => {
    text.format(3, 1, { bold: true });
    text.format(4, 3, { list: 'bullet' });
  });

  expect(merged(field, update).content).toEqual(field.content);
});

it.each([0, 1, 2])('OBJ-01 AK3: with item %d ticked should tick only this one', (index) => {
  const field = written(...['a', 'b', 'c'].map((text) => paragraph(text, open)));

  const ticked = merged(field, checkedUpdate(field, index, true));

  expect(ticked.content.content.map(({ attrs }) => attrs)).toEqual(
    [0, 1, 2].map((each) => (each === index ? done : open)),
  );
});

it.each([0, 1])('OBJ-01 AK3: with the tick of item %d taken away should be open again', (index) => {
  const field = written(paragraph('a', done), paragraph('b', done));

  const { content } = merged(field, checkedUpdate(field, index, false)).content;

  expect(content[index]?.attrs).toEqual(open);
  expect(content[1 - index]?.attrs).toEqual(done);
});

it('OBJ-01 AK4: with two people ticking different items should tick both', () => {
  const field = written(paragraph('a', open), paragraph('b', open));

  const both = merged(field, checkedUpdate(field, 0, true), checkedUpdate(field, 1, true));

  expect(both.content.content.map(({ attrs }) => attrs)).toEqual([done, done]);
});

it('with an item that does not exist should throw', () => {
  expect(() => checkedUpdate(written(paragraph('a', open)), 1, true)).toThrow(RangeError);
});

it.each([1, 2, 3])(
  'OBJ-01 AK3: with an older text in several elements should tick paragraph %d of it',
  (index) => {
    const doc = openTextDoc(empty);
    const elements = ['b\nc', 'd'].map((characters) => {
      const element = new Y.XmlElement('paragraph');
      element.insert(0, [new Y.XmlText(characters)]);
      return element;
    });
    textFragment(doc).insert(1, elements);
    for (const element of elements) element.setAttribute('list', 'check');
    const text = elements[0]?.get(0);
    if (text instanceof Y.XmlText) text.format(1, 1, { list: 'check' });
    const state = Y.encodeStateAsUpdate(doc).toBase64();
    const field = { ...empty, content: readRichText(doc), state };

    const { content } = merged(field, checkedUpdate(field, index, true)).content;

    expect(content.map(({ attrs }) => attrs?.checked)).toEqual(
      [undefined, false, false, false].map((each, at) => (at === index ? true : each)),
    );
  },
);

it('ZUS-01 AK3: with formatted text of someone else should lead to the same bytes everywhere', () => {
  const field = written(paragraph('one two', bullet, bold));
  const update = changed(field, (text) => {
    text.format(0, 3, { bold: null, italic: true });
    text.delete(2, 3);
  });

  const result = merge(field, update);

  if (typeof result === 'string') throw new Error(`The update was refused: ${result}`);
  expect(compactText({ ...field, tail: [result.update] })).toEqual(result.field);
});

it('with formatted text of someone else should not make a change of its own', () => {
  const field = written(paragraph('one two', undefined, bold));
  const update = changed(field, (text) => {
    text.delete(0, 7);
    text.insert(0, 'three', { italic: true });
  });
  const doc = openTextDoc(field);
  const origins: unknown[] = [];
  doc.on('update', (_update: Uint8Array, origin: unknown) => {
    origins.push(origin);
  });

  applyTextUpdate(doc, Uint8Array.fromBase64(update), 'board');

  expect(origins).toEqual(['board']);
});

it('B19: with damaged updates of formatted text should never throw nor return an unreadable field', async () => {
  const field = written(paragraph('one two', bullet, bold), paragraph('three', done, link));
  const update = Uint8Array.fromBase64(
    changed(field, (text, element) => {
      text.format(2, 6, { color: 'brick', bold: null });
      text.insert(3, '\n', attributesOfParagraph({ attrs: done }));
      element.setAttribute('list', 'number');
    }),
  );
  await fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.nat(update.length - 1), fc.nat(255)), { minLength: 1, maxLength: 4 }),
      (changes) => {
        const damaged = Uint8Array.from(update);
        for (const [index, byte] of changes) damaged[index] = byte;

        const result = merge(field, damaged.toBase64());

        if (typeof result === 'string') return;
        for (const reader of [result.field, { ...field, tail: [result.update] }]) {
          expect(readRichText(openTextDoc(reader))).toEqual(result.field.content);
        }
      },
    ),
    { seed, numRuns: 10_000 },
  );
});

it('OBJ-01 AK4: with text of others received ahead of the caret should still delete the right characters', () => {
  const words = 'one two three four five six seven eight nine ten';
  const field = newTextField(empty.generation, {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }],
  });
  const [own, other] = [openTextDoc(field), openTextDoc(field)];
  const textIn = (doc: Y.Doc): Y.XmlText => firstText(textFragment(doc));
  // Yjs remembers where it has deleted last, to find places nearby sooner.
  textIn(own).delete(words.length - 1, 1);
  textIn(other).insert(0, 'zero and ', {});

  applyTextUpdate(own, Y.encodeStateAsUpdate(other), 'board');
  textIn(own).delete('zero and '.length + words.length - 2, 1);

  expect(textIn(own).toString()).toBe('zero and one two three four five six seven eight nine t');
});

it('B19: with a list changed by values that pretend not to know each other should stop in time', () => {
  const doc = new Y.Doc({ gc: false });
  applyTextUpdate(doc, Uint8Array.fromBase64(empty.state));
  doc.clientID = 77;
  const before = Y.encodeStateVector(doc);
  const element = firstParagraph(textFragment(doc));
  doc.transact(() => {
    for (let index = 0; index < 2_000; index += 1) element.setAttribute('list', 'bullet');
    // Yjs would join them otherwise, and then there is nothing to compare.
    for (const item of doc.store.clients.get(77) ?? []) Object.assign(item, { origin: null });
  });

  const result = merge(empty, Y.encodeStateAsUpdate(doc, before).toBase64());

  expect(result).toBe('limit_reached');
});

it('OBJ-01 AK3: with a long text in many looks should still be accepted', () => {
  const nodes = Array.from(Array.from({ length: 400 }).keys(), (index) => ({
    type: 'text' as const,
    text: 'twenty characters ab',
    ...(index % 2 === 0 && { marks: [bold] }),
  }));

  const field = written({ type: 'paragraph', content: nodes });

  expect(plainText(field.content)).toHaveLength(8_000);
  expect(field.state.length).toBeLessThan(limits.textStateBytes);
});
