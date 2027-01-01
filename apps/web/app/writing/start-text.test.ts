import type { TextLine } from '@zukumi/engine';
import { expect, it } from 'vitest';
import { alignmentOf, plainContent } from './start-text';

const line = (inset: number): TextLine => ({
  paragraph: 0,
  start: 0,
  end: 5,
  next: 5,
  hyphen: false,
  ...{ top: 0, height: 26, fontSize: 20 },
  direction: 'ltr',
  width: 40,
  inset,
  pictures: [],
  parts: [],
  marker: null,
});

it('NOT-01 AK1: with several lines should make a paragraph of each, also of empty ones', () => {
  expect(plainContent('One\n\nTwo')).toEqual({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'One' }] },
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
    ],
  });
});

it.each([
  ['at the start', 0, 'start'],
  ['in the middle', 30, 'center'],
  ['at the end', 60, 'end'],
])('OBJ-01 AK1: with the line %s should line up the same way', (_case, inset, expected) => {
  expect(alignmentOf([line(inset)], 100)).toBe(expected);
});

it('OBJ-01 AK1: with nothing written yet should begin at the start', () => {
  expect(alignmentOf([], 100)).toBe('start');
});
