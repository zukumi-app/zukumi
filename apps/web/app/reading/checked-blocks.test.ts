import { readers, type Block } from '@zukumi/plugins';
import { expect, it } from 'vitest';
import { checkedBlocks } from './checked-blocks';

const text =
  '# Title\nSome **loud _and_** words\n- item\n  more\n1. next\n\n| a | b |\n| - | -: |\n| c | d |\n```ts\n  let e;\n```\n> - f\n>> g\n\nEnd\n===\n***';

it('with every word in its place should give back the blocks', () => {
  const blocks = readers.markdown(text);

  expect(checkedBlocks(JSON.stringify(blocks), text)).toEqual(blocks);
});

it('with a program should give back its lines, also the empty ones', () => {
  const program = 'let cake = 1;\n\n// Done';
  const blocks = readers.code(program);

  expect(checkedBlocks(JSON.stringify(blocks), program)).toEqual(blocks);
  expect(blocks).toMatchObject([{ type: 'code', lines: [{}, [], {}] }]);
});

const paragraph = (...pieces: [start: number, end: number][]): Block => ({
  type: 'paragraph',
  lines: [pieces.map(([start, end]) => ({ start, end }))],
});
const quote = (...blocks: Block[]): Block => ({ type: 'quote', blocks });
const table = (rows: number, columns: number): Block => ({
  type: 'table',
  rows: Array.from({ length: rows }, () => Array.from({ length: columns }, () => [])),
  sides: [],
});

it('with tables that the board can lay out at once should give them back', () => {
  const blocks = [table(50, 10), quote(table(500, 3)), table(5, 10)];

  expect(checkedBlocks(JSON.stringify(blocks), '')).toEqual(blocks);
});

it.each<[string, string, unknown]>([
  ['leaves out a word in the middle', 'one two', [paragraph([0, 3])]],
  ['leaves out the last word', 'one two', [paragraph([0, 4])]],
  ['leaves out a word in code', '`one two`', [paragraph([1, 4])]],
  [
    'leaves out the language of code',
    '```one\ntwo',
    [{ type: 'code', label: [], lines: [[{ start: 7, end: 10 }]] }],
  ],
  [
    'names a language that nobody knows',
    'one',
    [{ type: 'code', label: [], lines: [[{ start: 0, end: 3 }]], language: 'klingon' }],
  ],
  ['has code without lines', '', [{ type: 'code', label: [], lines: [] }]],
  ['leaves out a word in a quote', '> one two', [quote(paragraph([2, 5]))]],
  ['puts too many quotes into each other', '', [quote(quote(quote(quote(quote()))))]],
  ['names a place twice', 'one two', [paragraph([0, 3], [2, 7])]],
  ['turns the order round', 'one two', [paragraph([3, 7]), paragraph([0, 3])]],
  ['names a place behind the end', 'one', [paragraph([0, 4])]],
  ['names an empty place', 'one', [paragraph([0, 3], [3, 3])]],
  [
    'hides a word in the sign of a list',
    'one two',
    [
      {
        type: 'list',
        items: [{ level: 0, sign: { start: 0, end: 3 }, words: [{ start: 4, end: 7 }] }],
      },
    ],
  ],
  [
    'hides a word in the sign of a list within a quote',
    'one two',
    [
      quote({
        type: 'list',
        items: [{ level: 0, sign: { start: 0, end: 3 }, words: [{ start: 4, end: 7 }] }],
      }),
    ],
  ],
  ['has a list without items', '', [{ type: 'list', items: [] }]],
  ['has a table without cells', '', [{ type: 'table', rows: [[]], sides: [] }]],
  ['knows another side of a column', '', [{ ...table(1, 1), sides: ['left'] }]],
  ['has a table with too many cells', '', [table(101, 10)]],
  ['has too many cells in all of its tables', '', [table(60, 10), quote(table(60, 10))]],
  ['brings words of its own', 'one', [{ ...paragraph([0, 3]), words: 'other' }]],
  ['knows another block', 'one', [{ type: 'picture', words: [{ start: 0, end: 3 }] }]],
  [
    'knows another mark',
    'one',
    [{ type: 'paragraph', lines: [[{ start: 0, end: 3, marks: ['big'] }]] }],
  ],
])('with a plugin that %s should throw', (_what, given, answer) => {
  expect(() => checkedBlocks(JSON.stringify(answer), given)).toThrow(Error);
});

it.each<[string, unknown]>([
  ['an answer longer than any text needs', '['.repeat(1_000_001)],
  ['a list that would be read as one', ['[]']],
])('with %s should not even read it', (_what, answer) => {
  expect(() => checkedBlocks(answer, '')).toThrow('something else, or too much');
});
