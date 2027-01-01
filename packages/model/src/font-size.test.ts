import { expect, it } from 'vitest';
import { shareForSize, sizeWithShare } from './font-size.ts';
import { richTextSchema } from './rich-text.ts';
import { attributesOfMarks, marksOf } from './text/format.ts';

it.each([
  [24, 18],
  [8, 26],
  [13, 56],
  [400, 8],
  [8, 400],
])('should show size %d within a text of size %d', (size, textSize) => {
  expect(sizeWithShare(textSize, shareForSize(size, textSize))).toBe(size);
});

it('should give characters a whole size in a text that has become smaller', () => {
  expect(sizeWithShare(34, 2.4)).toBe(82);
});

it('should keep characters without a share as large as their text', () => {
  expect(sizeWithShare(17.123, null)).toBe(17.123);
});

it('should never draw characters larger than any text may be', () => {
  expect(sizeWithShare(400, 50)).toBe(400);
});

it('should keep the share of characters between marks and attributes', () => {
  const attributes = { color: '#1a2b3c', size: 1.5 } as const;

  const marks = marksOf(attributes);

  expect(marks).toEqual([
    { type: 'color', attrs: { color: '#1a2b3c' } },
    { type: 'size', attrs: { share: 1.5 } },
  ]);
  expect(attributesOfMarks(marks)).toEqual(attributes);
});

it.each([0, 0.01, 51, Number.NaN, '2'])('should refuse the share %j', (share) => {
  const marks = [{ type: 'size', attrs: { share } }];
  const content = [{ type: 'paragraph', content: [{ type: 'text', text: 'a', marks }] }];

  expect(richTextSchema.safeParse({ type: 'doc', content }).success).toBe(false);
});
