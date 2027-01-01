import type { FreeColor } from '@zukumi/model';
import { expect, it } from 'vitest';
import { contentOfHtml, ownLine, type PastedNode } from './pasted-html';

type Child = PastedNode | string;
const colorOf = (digits: string): FreeColor => `#${digits}`;

function text(value: string): PastedNode {
  return { nodeName: '#text', nodeValue: value, childNodes: [] };
}

/** An element as a browser would read it. */
function el(name: string, attributes: Record<string, string>, ...children: Child[]): PastedNode {
  return {
    nodeName: name.toUpperCase(),
    nodeValue: null,
    childNodes: children.map((child) => (typeof child === 'string' ? text(child) : child)),
    getAttribute: (attribute) => attributes[attribute] ?? null,
  };
}

/** Every line as its text, with its marks in brackets and its list ahead. */
function linesOf(...children: Child[]): string[] {
  return contentOfHtml(el('body', {}, ...children)).content.map(({ attrs, content = [] }) => {
    const sign = { bullet: '-', number: '1.', check: attrs?.checked === true ? '[x]' : '[ ]' };
    const list = attrs === undefined ? '' : `${'>'.repeat(attrs.level)}${sign[attrs.list]} `;
    const parts = content.map(({ text: characters, marks = [] }) => {
      const names = marks.map((mark) =>
        'attrs' in mark ? Object.values<string | number>(mark.attrs)[0] : mark.type,
      );
      return names.length === 0 ? characters : `(${characters}|${names.join(',')})`;
    });
    return list + parts.join('');
  });
}

it('OBJ-01 AK6: with marks as elements or as styles should keep them', () => {
  const lines = linesOf(
    el(
      'p',
      {},
      'a ',
      el('strong', {}, 'b', el('em', {}, 'c')),
      ' ',
      el('u', {}, 'd'),
      el('del', {}, 'e'),
    ),
    el('p', {}, el('span', { style: 'font-weight:700; font-style:italic' }, 'f')),
    el('p', {}, el('span', { style: 'text-decoration: underline line-through' }, 'g')),
  );

  expect(lines).toEqual([
    'a (b|bold)(c|bold,italic) (d|underline)(e|strike)',
    '(f|bold,italic)',
    '(g|underline,strike)',
  ]);
});

it('OBJ-01 AK6: with fonts, sizes, colours and pictures should leave them behind', () => {
  const lines = linesOf(
    el('p', { style: 'font: 30px Papyrus' }, el('font', { color: 'red' }, 'a')),
    el(
      'p',
      { style: 'color: red; background: blue' },
      'b',
      el('img', { src: 'https://example.org/c' }),
    ),
  );

  expect(lines).toEqual(['a', 'b']);
});

it('OBJ-01 AK6: with text from Google Docs should not take its wrapper for bold', () => {
  const lines = linesOf(
    el(
      'b',
      { style: 'font-weight:normal;', id: 'docs-internal-guid' },
      el('p', {}, el('span', { style: 'font-weight:400' }, 'plain')),
      el(
        'ul',
        {},
        el('li', { 'aria-level': '1' }, el('p', {}, 'one')),
        el('ul', {}, el('li', {}, 'two')),
      ),
    ),
  );

  expect(lines).toEqual(['plain', '- one', '>- two']);
});

it('OBJ-01 AK6: with nested lists should keep their order, signs and levels', () => {
  const lines = linesOf(
    'before',
    el(
      'ol',
      {},
      '\n',
      el('li', {}, 'one', el('ul', {}, el('li', {}, 'two'))),
      '\n',
      el('li', {}, 'three'),
    ),
    'after',
  );

  expect(lines).toEqual(['before', '1. one', '>- two', '1. three', 'after']);
});

it('OBJ-01 AK6: with lists deeper than allowed should stop at the last level', () => {
  const deep = Array.from({ length: 7 }).reduce<Child>(
    (inner) => el('ul', {}, el('li', {}, inner)),
    'a',
  );

  expect(linesOf(deep)).toEqual(['>>>>- a']);
});

it('OBJ-01 AK6: with boxes in front of items should make a check list', () => {
  const lines = linesOf(
    el(
      'ul',
      {},
      el('li', {}, el('input', { type: 'checkbox', checked: '' }), ' one'),
      el('li', {}, el('label', {}, el('input', { type: 'checkbox' }), 'two')),
      el('li', { role: 'checkbox', 'aria-checked': 'true' }, 'three'),
      el('li', {}, 'four', el('ul', {}, el('li', {}, el('input', { type: 'checkbox' }), 'five'))),
    ),
  );

  expect(lines).toEqual(['[x] one', '[ ] two', '[x] three', '- four', '>[ ] five']);
});

it('OBJ-01 AK6: with lists from Word should read them from its styles and drop the written signs', () => {
  const item = (level: number, sign: string, words: string) =>
    el(
      'p',
      { class: 'MsoListParagraph', style: `mso-list:l0 level${String(level)} lfo1` },
      el(
        'span',
        {},
        el('span', { style: 'mso-list:Ignore' }, sign, el('span', {}, '\u00A0\u00A0 ')),
      ),
      words,
    );

  expect(linesOf(item(1, '·', 'one'), item(2, 'o', 'two'), item(1, '2.', 'three'))).toEqual([
    '- one',
    '>- two',
    '1. three',
  ]);
});

it('OBJ-01 AK6: with links should keep safe addresses and only the words of all others', () => {
  const link = (href: string) => el('p', {}, el('a', { href }, el('u', {}, 'a')));

  const lines = linesOf(
    link('https://example.org/b'),
    link('mailto:mira@example.org'),
    link('javascript:alert(1)'),
    link('data:text/html,b'),
    link('/relative'),
  );

  expect(lines.slice(0, 2)).toEqual(['(a|https://example.org/b)', '(a|mailto:mira@example.org)']);
  expect(lines.slice(2)).toEqual(['(a|underline)', '(a|underline)', '(a|underline)']);
});

it('OBJ-01 AK7: with a line that claims to come from a board should not trust its address', () => {
  const claiming = el('p', { [ownLine]: '' }, el('a', { href: 'javascript:alert(1)' }, 'a'));

  expect(linesOf(claiming)).toEqual(['a']);
});

it('OBJ-01 AK7: with scripts, styles and comments should not even show their text', () => {
  const comment: PastedNode = { nodeName: '#comment', nodeValue: 'a', childNodes: [] };

  expect(linesOf(el('style', {}, 'b'), el('script', {}, 'c'), comment, 'd')).toEqual(['d']);
});

it('with spaces and breaks of the source should show what a browser would', () => {
  const lines = linesOf(
    '\n  ',
    el('div', {}, '  one\n  two ', el('b', {}, ' three'), el('br', {})),
    el('div', {}, el('br', {})),
    el('div', {}, 'four', el('br', {}), 'five '),
    el('table', {}, el('tr', {}, el('td', {}, 'a'), el('td', {}, 'b'))),
  );

  expect(lines).toEqual(['one two (three|bold)', '', 'four', 'five', 'a b']);
});

it('with preformatted text should keep its spaces and lines', () => {
  const lines = linesOf(
    el('pre', {}, 'a  b\n\nc'),
    el('p', { style: 'white-space: pre-wrap' }, 'd  e'),
  );

  expect(lines).toEqual(['a  b', '', 'c', 'd  e']);
});

it('with text of this application should keep its lists and colours', () => {
  const lines = linesOf(
    el(
      'p',
      { 'data-list': 'check', 'data-level': '2', 'data-checked': 'true' },
      el('span', { 'data-ink': 'brick' }, 'a'),
      el('span', { 'data-ink': 'url(x)' }, 'b'),
    ),
    el('p', { 'data-list': 'bullet', 'data-level': '99' }, 'c'),
  );

  expect(lines).toEqual(['>>[x] (a|brick)b', '>>>>- c']);
});

it('with characters of an own size or a free colour should keep both', () => {
  const free = colorOf('3366cc');
  const pasted = contentOfHtml(
    el(
      'p',
      {},
      el('span', { 'data-share': '1.5' }, el('span', { 'data-ink': free }, 'a')),
      el('span', { 'data-share': 'huge' }, 'b'),
    ),
  );

  expect(pasted.content[0]?.content).toEqual([
    {
      type: 'text',
      text: 'a',
      marks: [
        { type: 'color', attrs: { color: free } },
        { type: 'size', attrs: { share: 1.5 } },
      ],
    },
    { type: 'text', text: 'b' },
  ]);
});

it('with nothing to read should be an empty line', () => {
  expect(contentOfHtml(el('body', {}))).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
});

it('OBJ-01 AK6: with an empty line of this application should keep it, also in a list', () => {
  const own = (attributes: Record<string, string>, ...children: Child[]) =>
    el('p', { style: 'white-space: pre-wrap', ...attributes }, ...children);

  expect(linesOf(own({}, 'a'), own({}), own({ 'data-list': 'bullet' }), own({}, 'b'))).toEqual([
    'a',
    '',
    '- ',
    'b',
  ]);
});

it('with directions should only keep those this application has written', () => {
  const { content } = contentOfHtml(
    el('body', {}, el('p', { dir: 'rtl' }, 'a'), el('p', { 'data-direction': 'rtl' }, 'b')),
  );

  expect(content.map(({ direction }) => direction)).toEqual([undefined, 'rtl']);
});
