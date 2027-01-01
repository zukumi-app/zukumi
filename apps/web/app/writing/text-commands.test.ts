import { limits, type ParagraphAttrs, type RichText } from '@zukumi/model';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { contentOf, docFrom } from './editor-schema';
import {
  commanded,
  deleteAhead,
  deleteMarked,
  deleteNext,
  leaveList,
  lookOf,
  splitLine,
  type TextCommand,
} from './text-commands';

type Line = readonly [text: string, list?: ParagraphAttrs];
const bullet: ParagraphAttrs = { list: 'bullet', level: 0 };
const check = (checked: boolean): ParagraphAttrs => ({ list: 'check', level: 0, checked });

function stateOf(content: RichText, from: number, to = from): EditorState {
  const doc = docFrom(content);
  return EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
}

function linesOf(...lines: Line[]): RichText {
  return {
    type: 'doc',
    content: lines.map(([text, attrs]) => ({
      type: 'paragraph',
      ...(attrs !== undefined && { attrs }),
      ...(text !== '' && { content: [{ type: 'text', text }] }),
    })),
  };
}

function after(state: EditorState, transaction: Transaction | null): EditorState {
  return transaction === null ? state : state.apply(transaction);
}

function run(state: EditorState, ...commands: TextCommand[]): EditorState {
  return commands.reduce((current, command) => after(current, commanded(current, command)), state);
}

function shown({ doc }: EditorState): unknown[] {
  return contentOf(doc).content.map(({ attrs, content = [] }) => [
    content.map(({ text }) => text).join(''),
    ...(attrs === undefined ? [] : [attrs]),
  ]);
}

it('OBJ-01 AK3: with partly bold text marked should make all of it bold, then none', () => {
  const start = run(stateOf(linesOf(['one two']), 1, 4), { type: 'bold' });
  const { doc } = start;
  const all = start.apply(start.tr.setSelection(TextSelection.create(doc, 1, 8)));

  const bold = run(all, { type: 'bold' });
  const plain = run(bold, { type: 'bold' });

  expect(lookOf(all).switches).toEqual([]);
  expect(contentOf(bold.doc).content[0]?.content).toEqual([
    { type: 'text', text: 'one two', marks: [{ type: 'bold' }] },
  ]);
  expect(contentOf(plain.doc)).toEqual(linesOf(['one two']));
});

it('OBJ-01 AK3: with nothing marked should give the look to all characters and the next ones', () => {
  const state = run(
    stateOf(linesOf(['one']), 4),
    { type: 'italic' },
    { type: 'color', color: 'brick' },
  );

  const typed = state.apply(state.tr.insertText('!'));

  expect(lookOf(state)).toMatchObject({ switches: ['italic'], color: 'brick' });
  expect(contentOf(typed.doc).content[0]?.content).toEqual([
    {
      type: 'text',
      text: 'one!',
      marks: [{ type: 'italic' }, { type: 'color', attrs: { color: 'brick' } }],
    },
  ]);
});

it('OBJ-01 AK3: with nothing marked should change single characters that look different, too', () => {
  const partly = run(
    stateOf(linesOf(['one two'], ['three']), 1, 4),
    { type: 'bold' },
    { type: 'color', color: 'brick' },
  );
  const caret = partly.apply(partly.tr.setSelection(TextSelection.create(partly.doc, 6)));

  const all = run(caret, { type: 'bold' }, { type: 'color', color: 'blue' });
  const none = run(all, { type: 'bold' }, { type: 'color', color: null });

  expect(lookOf(caret)).toMatchObject({ switches: [], color: undefined });
  expect(lookOf(all)).toMatchObject({ switches: ['bold'], color: 'blue' });
  expect(all.selection.from).toBe(6);
  expect(contentOf(none.doc)).toEqual(linesOf(['one two'], ['three']));
});

it('OBJ-01 AK3: with an empty text should give the look to what is written next', () => {
  const state = run(stateOf(linesOf(['']), 1), { type: 'bold' }, { type: 'share', share: 2 });

  const typed = state.apply(state.tr.insertText('!'));

  expect(lookOf(state)).toMatchObject({ switches: ['bold'], share: 2 });
  expect(lookOf(typed)).toMatchObject({ switches: ['bold'], share: 2 });
});

it('OBJ-01 AK3: with the caret inside a link should change or end the whole link', () => {
  const linked = run(stateOf(linesOf(['see here now']), 5, 9), {
    type: 'link',
    href: 'https://example.org',
  });
  const partlyBold = run(
    linked.apply(linked.tr.setSelection(TextSelection.create(linked.doc, 5, 7))),
    { type: 'bold' },
  );
  const inside = partlyBold.apply(
    partlyBold.tr.setSelection(TextSelection.create(partlyBold.doc, 8)),
  );

  const changed = run(inside, { type: 'link', href: 'https://example.com' });
  const ended = run(inside, { type: 'link', href: null });

  expect(lookOf(inside).link).toBe('https://example.org');
  expect(changed.doc.textContent).toBe('see here now');
  expect(lookOf(changed).link).toBe('https://example.com');
  expect(JSON.stringify(contentOf(changed.doc))).not.toContain('example.org');
  expect(JSON.stringify(contentOf(ended.doc))).not.toContain('link');
});

it('OBJ-01 AK3: with nothing marked should write the address as a link and go on without it', () => {
  const state = run(stateOf(linesOf(['']), 1), { type: 'link', href: 'mailto:mira@example.org' });

  const typed = state.apply(state.tr.insertText('!'));

  expect(contentOf(typed.doc).content[0]?.content).toEqual([
    {
      type: 'text',
      text: 'mira@example.org',
      marks: [{ type: 'link', attrs: { href: 'mailto:mira@example.org' } }],
    },
    { type: 'text', text: '!' },
  ]);
});

it('OBJ-01 AK3: with several lines marked should make one list of them and end it again', () => {
  const state = stateOf(linesOf(['one'], ['two', check(true)], ['three']), 2, 8);

  const list = run(state, { type: 'list', list: 'number' });
  const ended = run(list, { type: 'list', list: 'number' });

  const number = { list: 'number', level: 0 };
  expect(shown(list)).toEqual([['one', number], ['two', number], ['three']]);
  expect(lookOf(list).list).toBe('number');
  expect(shown(ended)).toEqual([['one'], ['two'], ['three']]);
});

it('OBJ-01 AK3: with indenting should stop at the last level and end the list ahead of the first', () => {
  const state = stateOf(linesOf(['one', bullet], ['two']), 2, 7);
  const deeper = run(state, ...Array.from({ length: 6 }, () => ({ type: 'indent' }) as const));
  const back = run(state, { type: 'outdent' });

  expect(shown(deeper)).toEqual([['one', { list: 'bullet', level: 4 }], ['two']]);
  expect(shown(back)).toEqual([['one'], ['two']]);
  expect(commanded(back, { type: 'outdent' })).toBeNull();
});

it('OBJ-01 AK3: with some items ticked should tick all of them first', () => {
  const state = stateOf(linesOf(['one', check(true)], ['two', check(false)]), 2, 7);

  const ticked = run(state, { type: 'tick' });
  const open = run(ticked, { type: 'tick' });

  expect(shown(ticked)).toEqual([
    ['one', check(true)],
    ['two', check(true)],
  ]);
  expect(shown(open)).toEqual([
    ['one', check(false)],
    ['two', check(false)],
  ]);
});

it.each([
  [
    'in the middle of a ticked item',
    ['one', check(true)],
    3,
    [
      ['on', check(true)],
      ['e', check(false)],
    ],
  ],
  [
    'ahead of a ticked item',
    ['one', check(true)],
    1,
    [
      ['', check(false)],
      ['one', check(true)],
    ],
  ],
  [
    'behind an item',
    ['one', bullet],
    4,
    [
      ['one', bullet],
      ['', bullet],
    ],
  ],
  ['in an empty item', ['', bullet], 1, [['']]],
  [
    'in an empty item further in',
    ['', { ...bullet, level: 2 }],
    1,
    [['', { ...bullet, level: 1 }]],
  ],
] as const)('OBJ-01 AK3: with Enter %s should go on as expected', (_name, line, caret, lines) => {
  const state = stateOf(linesOf(line), caret);

  expect(shown(state.apply(splitLine(state)))).toEqual(lines);
});

it('OBJ-01 AK3: with Enter behind bold text should go on in bold', () => {
  const bold = run(stateOf(linesOf(['one']), 1, 4), { type: 'bold' });
  const atEnd = bold.apply(bold.tr.setSelection(TextSelection.create(bold.doc, 4)));

  const next = atEnd.apply(splitLine(atEnd));

  expect(lookOf(next).switches).toEqual(['bold']);
});

it('OBJ-01 AK3: with backspace ahead of an item should end the list before it joins lines', () => {
  const state = stateOf(linesOf(['one'], ['two', bullet]), 6);

  const plain = after(state, leaveList(state));

  expect(shown(plain)).toEqual([['one'], ['two']]);
  expect(leaveList(plain)).toBeNull();
});

it.each([
  ['a break', 4, 6, [['onetwo'], ['three']]],
  ['parts of two lines', 3, 7, [['onwo'], ['three']]],
  ['a whole line and its break', 6, 11, [['one'], ['three']]],
] as const)(
  'OBJ-01 AK4: with %s marked should take away exactly that',
  (_name, from, to, lines) => {
    const state = stateOf(linesOf(['one'], ['two'], ['three']), from, to);

    expect(shown(after(state, deleteMarked(state)))).toEqual(lines);
  },
);

it('with nothing marked should leave deleting to others', () => {
  expect(deleteMarked(stateOf(linesOf(['one']), 2))).toBeNull();
});

it('OBJ-01 AK3: with bold words marked and written over should go on in bold', () => {
  const bold = run(stateOf(linesOf(['one two']), 5, 8), { type: 'bold' });

  const deleted = after(bold, deleteMarked(bold));

  const typed = deleted.apply(deleted.tr.insertText('three'));

  expect(shown(deleted)).toEqual([['one ']]);
  expect(contentOf(typed.doc).content[0]?.content?.at(-1)).toEqual({
    type: 'text',
    text: 'three',
    marks: [{ type: 'bold' }],
  });
});

it.each([
  ['a letter', 'one', 2, 'oe'],
  ['an emoji of several parts', 'a👩‍🚀b', 2, 'ab'],
  ['nothing at the end of the line', 'one', 4, 'one'],
])('OBJ-01 AK4: with Delete ahead of %s should take away exactly that', (_name, text, at, rest) => {
  const state = stateOf(linesOf([text], ['two']), at);

  expect(shown(after(state, deleteNext(state)))).toEqual([[rest], ['two']]);
});

it('OBJ-01 AK4: with a done item and a plain line made a check list should keep the tick', () => {
  const state = stateOf(linesOf(['one', check(true)], ['two']), 1, 7);

  const list = run(state, { type: 'list', list: 'check' });

  expect(shown(list)).toEqual([
    ['one', check(true)],
    ['two', check(false)],
  ]);
});

it('with a text longer than allowed should leave what is marked to the character that replaces it', () => {
  const [most, more] = [limits.textCharactersWhileWriting, limits.textCharactersWhileWriting + 1];
  const marked = (count: number) => stateOf(linesOf(['x'.repeat(count)]), 1, 2);

  expect(deleteAhead(marked(most), 'y')?.docChanged).toBe(true);
  expect(deleteAhead(marked(more), 'y')).toBeNull();
});

it.each([
  ['an input method', 'Process'],
  ['a dead key', 'Dead'],
  ['an emoji', '🎉'],
])(
  'with a full text and %s about to write should leave what is marked until there is something in its place',
  (_name, key) => {
    const full = 'x'.repeat(limits.textCharactersWhileWriting);

    expect(deleteAhead(stateOf(linesOf([full]), 1, 2), key)).toBeNull();
  },
);

it('with enough room for an input method should take away what is marked ahead of it', () => {
  const state = stateOf(linesOf(['one two']), 1, 4);

  expect(shown(after(state, deleteAhead(state, 'Process')))).toEqual([[' two']]);
});

it('with a direction chosen for several lines should give it to each, and to the next one', () => {
  const state = stateOf(linesOf(['one', bullet], ['מים 14'], ['three']), 2, 8);

  const chosen = run(state, { type: 'direction', direction: 'rtl' });
  const next = chosen.apply(splitLine(chosen));
  const automatic = run(chosen, { type: 'direction', direction: null });

  const directionsOf = ({ doc }: EditorState) =>
    contentOf(doc).content.map(({ direction }) => direction);
  expect(directionsOf(chosen)).toEqual(['rtl', 'rtl', undefined]);
  expect(lookOf(chosen).direction).toBe('rtl');
  expect(directionsOf(next)).toEqual(['rtl', 'rtl', undefined]);
  expect(contentOf(automatic.doc)).toEqual(contentOf(state.doc));
});

it.each([
  ['only Latin letters', linesOf(['Glue (14)']), false],
  ['Arabic letters further down', linesOf(['Glue'], ['14 غراء']), true],
  ['Hebrew letters', linesOf(['דבק']), true],
  ['a chosen direction', docOfDirected('Glue'), true],
])('with %s should offer the direction only if it matters', (_case, content, isAsking) => {
  expect(lookOf(stateOf(content, 1)).asksForDirection).toBe(isAsking);
});

function docOfDirected(text: string): RichText {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', direction: 'ltr', content: [{ type: 'text', text }] }],
  };
}

it('with a size for marked characters should keep it as a share, and take it away again', () => {
  const start = stateOf(linesOf(['one two']), 1, 4);
  const larger = run(start, { type: 'share', share: 1.5 });

  expect(lookOf(larger).share).toBe(1.5);
  expect(contentOf(larger.doc).content[0]?.content?.[0]?.marks).toEqual([
    { type: 'size', attrs: { share: 1.5 } },
  ]);
  expect(contentOf(run(larger, { type: 'share', share: null }).doc)).toEqual(contentOf(start.doc));
});

it('with several sizes marked should name none', () => {
  const mixed = run(stateOf(linesOf(['one two']), 1, 4), { type: 'share', share: 2 });
  const all = mixed.apply(mixed.tr.setSelection(TextSelection.create(mixed.doc, 1, 8)));

  expect(lookOf(all).share).toBeUndefined();
});

it('with several sizes should take each to its next one, and back to the one of the text', () => {
  const mixed = run(stateOf(linesOf(['one two']), 1, 4), { type: 'share', share: 2 });
  const step = { type: 'step', textSize: 16, largest: 72 } as const;

  const larger = run(mixed, { ...step, by: 1 });
  const all = larger.apply(larger.tr.setSelection(TextSelection.create(larger.doc, 1, 8)));
  const smaller = run(all, { ...step, by: -1 });

  expect(contentOf(all.doc).content[0]?.content).toEqual([
    { type: 'text', text: 'one', marks: [{ type: 'size', attrs: { share: 36 / 16 } }] },
    { type: 'text', text: ' two' },
  ]);
  expect(contentOf(smaller.doc).content[0]?.content).toEqual([
    { type: 'text', text: 'one', marks: [{ type: 'size', attrs: { share: 2 } }] },
    { type: 'text', text: ' two', marks: [{ type: 'size', attrs: { share: 14 / 16 } }] },
  ]);
});
