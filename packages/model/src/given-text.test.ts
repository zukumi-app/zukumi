import { expect, it } from 'vitest';
import { givenText, isSameText } from './given-text.ts';
import type { Paragraph, ParagraphAttrs } from './rich-text.ts';

const line = (text: string, attrs?: ParagraphAttrs): Paragraph => ({
  type: 'paragraph',
  ...(attrs !== undefined && { attrs }),
  ...(text !== '' && { content: [{ type: 'text', text }] }),
});

it('with lists of the board should write their signs, as the board counts them', () => {
  const content = [
    line('# Title'),
    line(''),
    line('a', { list: 'number', level: 0 }),
    line('b', { list: 'bullet', level: 1 }),
    line('c', { list: 'number', level: 0 }),
    line('d', { list: 'check', level: 0, checked: true }),
    line('e', { list: 'check', level: 2, checked: false }),
  ];

  expect(givenText({ type: 'doc', content }).text.split('\n')).toEqual([
    '# Title',
    '',
    '1. a',
    '    - b',
    '2. c',
    '- [x] d',
    '        - [ ] e',
  ]);
});

it('with a look chosen in the bar should name its place and add no signs', () => {
  const item: Paragraph = {
    type: 'paragraph',
    attrs: { list: 'bullet', level: 0 },
    content: [
      { type: 'text', text: 'is ' },
      { type: 'text', text: '2 * 3', marks: [{ type: 'bold' }] },
    ],
  };

  expect(givenText({ type: 'doc', content: [line('Sum'), item] })).toEqual({
    text: 'Sum\n- is 2 * 3',
    starts: [0, 6],
    looks: [{ start: 9, end: 14, marks: [{ type: 'bold' }] }],
    directions: [],
  });
});

it('with a direction chosen for a paragraph should name its place together with its sign', () => {
  const item: Paragraph = { ...line('Cake', { list: 'bullet', level: 1 }), direction: 'rtl' };

  const { text, directions } = givenText({ type: 'doc', content: [line('Plan'), item] });

  expect(directions).toEqual([{ start: 5, end: text.length, direction: 'rtl' }]);
});

it('with only another direction should not be the same text', () => {
  const words = line('Cake');
  const before = givenText({ type: 'doc', content: [words] });
  const after = givenText({ type: 'doc', content: [{ ...words, direction: 'rtl' }] });

  expect(isSameText(before, after)).toBe(false);
});

it('with signs in front should know where the characters of each paragraph begin', () => {
  const content = [
    line('Plan'),
    line('first', { list: 'number', level: 0 }),
    line(''),
    line('done', { list: 'check', level: 1, checked: true }),
  ];

  const { text, starts } = givenText({ type: 'doc', content });

  expect(starts.map((start) => text.slice(start).split('\n')[0])).toEqual([
    'Plan',
    'first',
    '',
    'done',
  ]);
});
