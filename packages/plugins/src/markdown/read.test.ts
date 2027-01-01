import { expect, it } from 'vitest';
import type { Block, Words } from '../plugin.ts';
import { read } from './read.ts';

/**
 * What people get to see, in short: p(plain <bold:text>), 1[-](an item on the second level) and
 * 1[](a line that goes on with it), table[start,,end](a|b|c), code[language](lines) or quote(p(text)).
 */
function shown(text: string): string {
  const words = (pieces: Words): string =>
    pieces
      .map(({ start, end, marks = [] }) => [marks.join('+'), text.slice(start, end)])
      .map(([marks = '', part = '']) => (marks === '' ? part : `<${marks}:${part}>`))
      .join('');
  const block = (each: Block): string => {
    if (each.type === 'heading') return `h${String(each.level)}(${words(each.words)})`;
    if (each.type === 'paragraph') return `p(${each.lines.map(words).join('\n')})`;
    if (each.type === 'separator') return 'separator';
    if (each.type === 'table') {
      const rows = each.rows.map((row) => row.map(words).join('|')).join('/');
      return `table${each.sides.length === 0 ? '' : `[${each.sides.join()}]`}(${rows})`;
    }
    if (each.type === 'code')
      return `code[${words(each.label)}](${each.lines.map(words).join('\n')})`;
    if (each.type === 'quote') return `quote(${each.blocks.map(block).join(' ')})`;
    return each.items
      .map(({ level, sign: { start, end } = { start: 0, end: 0 }, words: item }) => {
        return `${String(level)}[${text.slice(start, end)}](${words(item)})`;
      })
      .join(' ');
  };
  return read(text).map(block).join(' ');
}

it.each([
  ['# Title', 'h1(Title)'],
  ['## Title', 'h2(Title)'],
  ['### Title', 'h3(Title)'],
  ['###### Title', 'h3(Title)'],
  ['  # **loud**', 'h1(<bold:loud>)'],
  ['Words\n# Title\nWords', 'p(Words) h1(Title) p(Words)'],
  ['## Title ##', 'h2(Title)'],
  ['# Title ### ', 'h1(Title)'],
  ['# C#', 'h1(C#)'],
  ['# a \\#', 'h1(a #)'],
  ['Title\n===', 'h1(Title)'],
  [' **a** b \n-----\nc', 'h2(<bold:a> b) p(c)'],
  ['a\nb\n---\nc', 'p(a) h2(b) p(c)'],
])('with the heading %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it.each([
  ['**loud** *soft* _soft_ ~~gone~~', 'p(<bold:loud> <italic:soft> <italic:soft> <strike:gone>)'],
  ['**sun**flower', 'p(<bold:sun>flower)'],
  ['(*a*), _b_!', 'p((<italic:a>), <italic:b>!)'],
  ['\\*a\\* and \\- b', 'p(*a* and - b)'],
  ['\\> a', 'p(> a)'],
  ['*a\\*', 'p(*a*)'],
  ['**a\\_b**', 'p(<bold:a><bold:_b>)'],
  ['`a` `**b**` `c\\*d`', 'p(<code:a> <code:**b**> <code:c\\*d>)'],
  ['**`a*b` c**', 'p(<bold+code:a*b><bold: c>)'],
  ['*a `b*` c*', 'p(<italic:a ><italic+code:b*><italic: c>)'],
  ['a\\`b` c`', 'p(a`b<code: c>)'],
  ['***a***', 'p(<italic+bold:a>)'],
  ['**a *b* c**', 'p(<bold:a ><bold+italic:b><bold: c>)'],
  ['**a *b***', 'p(<bold:a ><bold+italic:b>)'],
  ['***a** b*', 'p(<italic+bold:a><italic: b>)'],
  ['*a**b**c*', 'p(<italic:a><italic+bold:b><italic:c>)'],
  ['~~**a** _b_~~', 'p(<strike+bold:a><strike: ><strike+italic:b>)'],
  ['__a__ ___b___', 'p(<bold:a> <italic+bold:b>)'],
  ['****a****', 'p(<bold:a>)'],
  ['**a *b** c*', 'p(<bold:a *b> c*)'],
  ['*a**b*', 'p(<italic:a**b>)'],
  ['**a* b', 'p(**a* b)'],
])('with the marks in %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it.each([
  ['* a\n+ b\n1. c\n2) d', '0[*](a) 0[+](b) 0[1.](c) 0[2)](d)'],
  ['- a\n    - b\n  - c', '0[-](a) 1[-](b) 1[-](c)'],
  ['- a\n          - b', '0[-](a) 1[-](b)'],
  ['    - a\n\t- b', '0[-](a) 0[-](b)'],
  ['- a\n\t- b', '0[-](a) 1[-](b)'],
  ['1. a\n\n   - b\n\n2. c', '0[1.](a) 1[-](b) 0[2.](c)'],
  ['- a\nWords\n- b', '0[-](a) p(Words) 0[-](b)'],
  ['- a\n  **b**\n\n  c\nd', '0[-](a) 0[](<bold:b>) 0[](c) p(d)'],
  ['1. a\n   - b\n     c\n   d', '0[1.](a) 1[-](b) 1[](c) 0[](d)'],
  ['- a\n  # b\n  c', '0[-](a) h1(b) p(  c)'],
  ['  - a\n  b', '0[-](a) p(  b)'],
  ['- a\n  b\n  ---', '0[-](a) h2(b)'],
  ['- # a', '0[-](# a)'],
  ['- ', '0[-]()'],
  [
    '- a\n  - b\n    - c\n      - d\n        - e\n          - f',
    '0[-](a) 1[-](b) 2[-](c) 3[-](d) 4[-](e) 4[-](f)',
  ],
])('with the list %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it.each([
  ['| a | b |\n| c |  |', 'table(a|b/c|)'],
  ['| a |\n|---|', 'table[](a)'],
  [
    '| a | b | c | d |\n| :-- | :-: | --: | --- |\n| **e** |',
    'table[start,center,end,](a|b|c|d/<bold:e>)',
  ],
  ['a | b\n--- | --:\n1 | 2\n| 3\n\n4 | 5', 'table[,end](a|b/1|2/3) p(4 | 5)'],
  ['a \\| b | c\n-|-', 'table[,](a | b|c)'],
  ['a\n| b | c |\n| - | - |\n|', 'p(a) table[,](b|c/)'],
  ['| a \\| b | c |\n| d |', 'table(a | b|c/d)'],
  ['| a |\n| b |\n\n| c |\n| d |', 'table(a/b) table(c/d)'],
  ['a\n| b |\n| c |\nd', 'p(a) table(b/c) p(d)'],
])('with the table %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it.each([
  ...['**open', '2 * 3', '2*3*4', '10-20', '-5 degrees', '#topic', 'snake_case_name', 'C:\\temp'],
  ...['--', '-_-', '** a **', '**a\nb**', 'an__a__b', '1.5 litres', '| a |', 'a | b\nc | d', '=='],
  ...['`open', '``a``', '[offer](https://example.org)', '![picture](a.png)', '<b>', '  a'],
  ...['>100 people', '>= 5', 'a > b', '>', '>\n> '],
  ...['1234567890. a', '```a```', '~~a'],
])('without a meaning in %j should leave it as it is', (text) => {
  expect(shown(text)).toBe(`p(${text})`);
});

it.each([
  ['```\n# a\n\n- **b**\n```', 'code[](# a\n\n- **b**)'],
  ['```ts\nlet a = `b`;\n  a;\n```\n# c', 'code[ts](<keyword:let> a = <string:`b`>;\n  a;) h1(c)'],
  ['~~~ python \n| a |\n| b |', 'code[python](| a |\n| b |)'],
  ['```js title=a\nif', 'code[js title=a](<keyword:if>)'],
  ['```rust\nif 1', 'code[rust](if 1)'],
  [
    '- a\n  ```css\n  /* b\n  c */ 1\n  ```',
    '0[-](a) code[css](<comment:/* b>\n<comment:c */> <number:1>)',
  ],
  ['a\n```\nb', 'p(a) code[](b)'],
  ['````\n```\na\n```\n`````', 'code[](```\na\n```)'],
  ['```\n~~~\n``` b\n```', 'code[](~~~\n``` b)'],
  ['- a\n  ```\n  b\n    c\n d\n  ```\n- e', '0[-](a) code[](b\n  c\nd) 0[-](e)'],
  ['```\n```', 'code[]()'],
  ['```', 'code[]()'],
])('with the code %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it.each([
  ['> a\n> **b**\nc', 'quote(p(a\n<bold:b>)) p(c)'],
  ['a\n>b\n>\n> c\n\n> d', 'p(a) quote(p(b) p(c)) quote(p(d))'],
  ['> # a\n> - b\n>   - c', 'quote(h1(a) 0[-](b) 1[-](c))'],
  ['> ```ts\n> let a;\n>   b;\n> ```', 'quote(code[ts](<keyword:let> a;\n  b;))'],
  ['> a\n>> b\n> > c', 'quote(p(a) quote(p(b\nc)))'],
  ['>>>>> a', 'quote(quote(quote(quote(p(> a)))))'],
  ['- a\n  > b\n- c', '0[-](a) quote(p(b)) 0[-](c)'],
])('with the quote %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it.each([
  ['a\n\n---\nb', 'p(a) separator p(b)'],
  ['***\n___\n - - -', 'separator separator separator'],
  ['- a\n* * *\n- b\n---', '0[-](a) separator 0[-](b) separator'],
  ['> a\n> \n> ---\n---', 'quote(p(a) separator) separator'],
])('with the line between others in %j should show %s', (text, expected) => {
  expect(shown(text)).toBe(expected);
});

it('with an empty line should begin a new paragraph', () => {
  expect(shown('a\nb\n\n\nc')).toBe('p(a\nb) p(c)');
});
