import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import {
  emptyTextField,
  plainText,
  type Mark,
  type Paragraph,
  type ParagraphAttrs,
  type RichText,
  type TextField,
} from '../rich-text.ts';
import { richText, testId } from '../test-support/factories.ts';
import { anyText, looksOf } from '../test-support/formatted.ts';
import { firstText } from '../test-support/text-nodes.ts';
import { addParagraph, insertText } from '../test-support/typing.ts';
import {
  attributesOfParagraph,
  contentUpdate,
  openTextDoc,
  replaceRanges,
  textFragment,
  textUpdateFrom,
  withLook,
  yjsTextMerger,
  type FoundRange,
} from './index.ts';

vi.setConfig({ testTimeout: 60_000 });

const seed = 20_261_224;
const empty = emptyTextField(testId(1));

function merged(field: TextField, ...updates: string[]): TextField {
  return updates.reduce((current, update) => {
    const text = yjsTextMerger.begin().open(current);
    const refusal = text.add(update);
    const result = text.finish();
    if (refusal !== null || !result.ok) throw new Error('The update was refused');
    return result.field;
  }, field);
}

const written = (content: RichText): TextField => merged(empty, textUpdateFrom(content, empty));

/** Update of somebody who types at a place of the first paragraph. */
function typed(field: TextField, text: string, offset: number): string {
  const opened = openTextDoc(field);
  const updates: string[] = [];
  opened.on('update', (update: Uint8Array) => {
    updates.push(update.toBase64());
  });
  insertText(textFragment(opened), text, { offset });
  return updates[0] ?? '';
}

/** People often make a list of lines that are there already. */
function listedAfterwards(content: RichText): TextField {
  const [first, ...others] = content.content;
  const plain = others.map(({ content: nodes }): Paragraph => ({
    type: 'paragraph',
    ...(nodes !== undefined && { content: nodes }),
  }));
  const field = written({ type: 'doc', content: first === undefined ? [] : [first, ...plain] });
  const opened = openTextDoc(field);
  const updates: string[] = [];
  opened.on('update', (update: Uint8Array) => {
    updates.push(update.toBase64());
  });
  opened.transact(() => {
    const fragment = textFragment(opened);
    let lineBreak = -1;
    for (const { content: nodes = [], ...look } of content.content) {
      if (lineBreak >= 0) firstText(fragment).format(lineBreak, 1, attributesOfParagraph(look));
      lineBreak += nodes.reduce((sum, { text }) => sum + text.length, 1);
    }
  });
  return merged(field, ...updates);
}

function doc(...content: Paragraph[]): RichText {
  return { type: 'doc', content };
}

function paragraph(attrs: ParagraphAttrs | null, ...nodes: [string, ...Mark[]][]): Paragraph {
  return {
    type: 'paragraph',
    ...(attrs !== null && { attrs }),
    content: nodes.map(([text, ...marks]) => ({
      type: 'text',
      text,
      ...(marks.length > 0 && { marks }),
    })),
  };
}

const at = (index: number, start: number, end: number): FoundRange => ({
  paragraph: index,
  start,
  end,
});
const bold: Mark = { type: 'bold' };
const italic: Mark = { type: 'italic' };

it('SVE-01 AK3: with two places found should replace both and say what comes out', () => {
  const field = written(richText('Kasse auf', 'Die Kasse zu'));

  const { update, after } = replaceRanges(field, [at(0, 0, 5), at(1, 4, 9)], 'Theke');

  expect(plainText(after)).toBe('Theke auf\nDie Theke zu');
  expect(merged(field, update).content).toEqual(after);
});

it('SVE-01 AK3: with others typing in between meanwhile should keep what they type', () => {
  const field = written(richText('Kasse auf, Kasse zu'));
  const { update } = replaceRanges(field, [at(0, 0, 5), at(0, 11, 16)], 'Theke');
  const theirs = typed(field, ' um acht', 9);

  const results = [merged(field, update, theirs), merged(field, theirs, update)];

  expect(results.map(({ content }) => plainText(content))).toEqual([
    'Theke auf um acht, Theke zu',
    'Theke auf um acht, Theke zu',
  ]);
});

it('SVE-01 AK3: with a word in several looks should give all of it the look of its beginning', () => {
  const field = written(doc(paragraph(null, ['Die '], ['Kas', bold], ['se', italic], [' zu'])));

  const { after } = replaceRanges(field, [at(0, 4, 9)], 'Theke');

  expect(after).toEqual(doc(paragraph(null, ['Die '], ['Theke', bold], [' zu'])));
});

it('SVE-01 AK3: with the first word of a list item should keep the item', () => {
  const list = { list: 'bullet', level: 1 } as const;
  const field = written(doc(paragraph(list, ['Kasse']), paragraph(list, ['Kasse'])));

  const { after } = replaceRanges(field, [at(0, 0, 5), at(1, 0, 5)], 'Theke');

  expect(after).toEqual(doc(paragraph(list, ['Theke']), paragraph(list, ['Theke'])));
});

it.each(['Käse', ''])(
  'SVE-01 AK3: with the first word of an item replaced by "%s" should leave the next line out of the list',
  (replacement) => {
    const item = paragraph({ list: 'bullet', level: 0 }, ['Milch holen']);
    const field = listedAfterwards(
      doc(paragraph(null, ['Einkauf']), item, paragraph(null, ['bis Freitag'])),
    );

    const { update, after } = replaceRanges(field, [at(1, 0, 5)], replacement);

    expect(after.content.map(({ attrs }) => attrs?.list)).toEqual([undefined, 'bullet', undefined]);
    expect(merged(field, update).content).toEqual(after);
  },
);

it('SVE-01 AK3: with nothing to put in should take the word out', () => {
  const field = written(richText('Die Kasse zu'));

  expect(plainText(replaceRanges(field, [at(0, 4, 10)], '').after)).toBe('Die zu');
});

it('SVE-01 AK3: with paragraphs in elements of their own should find the right one', () => {
  const opened = openTextDoc(empty);
  const updates: string[] = [];
  opened.on('update', (update: Uint8Array) => {
    updates.push(update.toBase64());
  });
  opened.transact(() => {
    const fragment = textFragment(opened);
    insertText(fragment, 'Eins');
    addParagraph(fragment);
    insertText(fragment, 'Zwei', { paragraph: 1 });
  });
  const field = merged(empty, ...updates);

  expect(plainText(replaceRanges(field, [at(1, 0, 4)], 'Drei').after)).toBe('Eins\nDrei');
});

it.each([at(3, 0, 1), at(0, 9, 10)])(
  'with a place the text does not have should fail: %o',
  (range) => {
    expect(() => replaceRanges(written(richText('Kasse')), [range], 'Theke')).toThrow(RangeError);
  },
);

it.each([
  ['as a whole', written],
  ['with lists made after the lines', listedAfterwards],
])(
  'SVE-01 AK3: with any places in any text written %s should only change these',
  async (_case, writtenBy) => {
    await fc.assert(
      fc.property(
        anyText,
        fc.iterator(fc.nat(6), { minLength: Number.POSITIVE_INFINITY }),
        (content, sizes) => {
          const field = writtenBy(content);
          const lines = plainText(field.content).split('\n');
          const next = (): number => sizes.next().value ?? 0;
          const ranges = lines.flatMap((line, index) => {
            const found: FoundRange[] = [];
            // A search finds whole characters, never half an emoji.
            const characters = Array.from(line);
            const placeOf = (count: number): number => characters.slice(0, count).join('').length;
            for (let start = next(); start < characters.length;) {
              const end = Math.min(characters.length, start + 1 + next());
              found.push(at(index, placeOf(start), placeOf(end)));
              start = end + next();
            }
            return found;
          });
          const expected = lines.map((line, index) => {
            const own = ranges.filter((range) => range.paragraph === index);
            return own.reduceRight(
              (text, { start, end }) => `${text.slice(0, start)}#${text.slice(end)}`,
              line,
            );
          });

          const { update, after } = replaceRanges(field, ranges, '#');

          expect(plainText(after)).toBe(expected.join('\n'));
          expect(merged(field, update).content).toEqual(after);
          expect(after.content.map(({ attrs }) => attrs)).toEqual(
            field.content.content.map(({ attrs }) => attrs),
          );
        },
      ),
      { seed, numRuns: 500 },
    );
  },
);

it.each([
  ['as a whole', written],
  ['with lists made after the lines', listedAfterwards],
])(
  'SVE-01 AK3: with any replacement in a text written %s taken back and repeated should say the same as before',
  async (_case, writtenBy) => {
    await fc.assert(
      fc.property(anyText, fc.nat(5), fc.nat(9), fc.nat(9), (content, line, one, other) => {
        const field = writtenBy(content);
        const chosen = line % field.content.content.length;
        const characters = Array.from(plainText(field.content).split('\n')[chosen] ?? '');
        const [start = 0, end = 0] = [one, other]
          .map((count) => characters.slice(0, count).join('').length)
          .toSorted((a, b) => a - b);
        fc.pre(start < end);
        const { update, after } = replaceRanges(field, [at(chosen, start, end)], '#');
        const replaced = merged(field, update);

        const undone = merged(replaced, contentUpdate(replaced, field.content));
        const repeated = merged(undone, contentUpdate(undone, after));

        expect([undone.content, repeated.content]).toEqual([field.content, after]);
      }),
      { seed, numRuns: 500 },
    );
  },
);

it('SVE-01 AK3: with any text to become any other should lead there', async () => {
  await fc.assert(
    fc.property(anyText, anyText, (before, wanted) => {
      const field = written(before);

      const result = merged(field, contentUpdate(field, wanted));

      expect(looksOf(result.content)).toEqual(looksOf(written(wanted).content));
    }),
    { seed, numRuns: 500 },
  );
});

it('ZFL-13 AK2: with a replacement taken back should keep what others type next to it meanwhile', () => {
  const field = written(richText('Die Kasse ist zu'));
  const { update } = replaceRanges(field, [at(0, 4, 9)], 'Theke');
  const replaced = merged(field, update);
  const theirs = typed(replaced, ' heute', 16);

  const result = merged(replaced, contentUpdate(replaced, field.content), theirs);

  expect(plainText(result.content)).toBe('Die Kasse ist zu heute');
});

it('with emoji that share a half should not cut them apart', () => {
  const field = written(richText('a😀b'));

  const result = merged(field, contentUpdate(field, richText('a😁b')));

  expect(plainText(result.content)).toBe('a😁b');
});

it('with the same content should change nothing', () => {
  const field = written(richText('Kasse'));

  expect(merged(field, contentUpdate(field, richText('Kasse'))).state).toBe(field.state);
});

it('with a text that has never been written in should begin it', () => {
  expect(plainText(merged(empty, contentUpdate(empty, richText('Kasse'))).content)).toBe('Kasse');
});

it('OBJ-08 AK7: with a look for the whole text should keep the words, the lines and what others type', () => {
  const field = written(richText('Wood', 'Glue'));

  const { update, after } = withLook(field, { bold: true });
  const together = merged(field, typed(field, 'Oak ', 0), update).content;

  expect(plainText(after)).toBe('Wood\nGlue');
  const marks = [{ type: 'bold' }];
  expect(after.content.map(({ content }) => content)).toEqual([
    [{ type: 'text', text: 'Wood', marks }],
    [{ type: 'text', text: 'Glue', marks }],
  ]);
  expect(plainText(together)).toBe('Oak Wood\nGlue');
});

it('OBJ-08 AK7: with a look taken away should keep the others', () => {
  const { after: before } = withLook(written(richText('Wood')), { bold: true, italic: true });

  const { after } = withLook(written(before), { bold: null });

  expect(after.content[0]?.content?.[0]?.marks).toEqual([{ type: 'italic' }]);
});
