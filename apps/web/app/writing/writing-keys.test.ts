import { EditorState, TextSelection } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { docFrom, plainContent } from './editor-schema';
import { caretStep, lookKey, marksAll, plainEdgeKey, writingKey } from './writing-keys';
import { edgeKey, isUndo, joinLines, startsWriting } from './written-keys';

function press(key: string, change: Partial<KeyboardEvent> = {}, altGraph = false) {
  return {
    key,
    code: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    getModifierState: (name: string) => name === 'AltGraph' && altGraph,
    ...change,
  };
}

it.each([
  ['Escape', press('Escape'), 'leave'],
  ['Tab', press('Tab'), 'next_right'],
  ['Shift and Tab', press('Tab', { shiftKey: true }), 'previous'],
  ['Ctrl and Enter', press('Enter', { ctrlKey: true }), 'next_below'],
  ['⌘ and Enter', press('Enter', { metaKey: true }), 'next_below'],
  ['Enter, which starts a new line', press('Enter'), null],
  [
    'Ctrl, Alt and Enter, which ticks an item',
    press('Enter', { ctrlKey: true, altKey: true }),
    null,
  ],
  ['Ctrl and Tab, which changes the tab', press('Tab', { ctrlKey: true }), null],
  ['Alt and Tab, which changes the window', press('Tab', { altKey: true }), null],
])(
  'NOT-05 AK1, OBJ-04 AK8: with %s while writing should know what it means',
  (_name, key, meaning) => {
    expect(writingKey(key)).toBe(meaning);
  },
);

it.each([
  ['a letter', press('a'), true],
  ['an umlaut', press('ü'), true],
  ['an emoji', press('🎉'), true],
  ['a dead key', press('Dead'), true],
  ['an input method', press('Process'), true],
  ['AltGr and Q, an @ in German', press('@', { ctrlKey: true, altKey: true }, true), true],
  ['Alt and L, an @ on a Mac', press('@', { altKey: true }), true],
  ['a space, which selects', press(' '), false],
  ['an arrow', press('ArrowLeft'), false],
  ['Ctrl and Z', press('z', { ctrlKey: true }), false],
  ['⌘ and V, which pastes', press('v', { metaKey: true }), false],
  ['Alt and 1, which moves the view', press('¡', { altKey: true, code: 'Digit1' }), false],
])('ZFL-12 AK2: with %s on a selected note should decide whether writing starts', (...given) => {
  const [, key, expected] = given;

  expect(startsWriting(key)).toBe(expected);
});

/** On German keyboards. AltGr arrives as Ctrl and Alt, a Mac sends Alt alone. */
const altGr = { ctrlKey: true, altKey: true };
const alt = { altKey: true };

it.each([
  ['[', press('[', { ...altGr, code: 'Digit8' }, true), press('[', { ...alt, code: 'Digit5' })],
  [']', press(']', { ...altGr, code: 'Digit9' }, true), press(']', { ...alt, code: 'Digit6' })],
  ['{', press('{', { ...altGr, code: 'Digit7' }, true), press('{', { ...alt, code: 'Digit8' })],
  ['}', press('}', { ...altGr, code: 'Digit0' }, true), press('}', { ...alt, code: 'Digit9' })],
  [
    '|',
    press('|', { ...altGr, code: 'IntlBackslash' }, true),
    press('|', { ...alt, code: 'Digit7' }),
  ],
  ['@', press('@', { ...altGr, code: 'KeyQ' }, true), press('@', { ...alt, code: 'KeyL' })],
  [
    '\\',
    press('\\', { ...altGr, code: 'Minus' }, true),
    press('\\', { ...alt, shiftKey: true, code: 'Digit7' }),
  ],
  [
    '~',
    press('~', { ...altGr, code: 'BracketRight' }, true),
    press('Dead', { ...alt, code: 'KeyN' }),
  ],
  ['€', press('€', { ...altGr, code: 'KeyE' }, true), press('€', { ...alt, code: 'KeyE' })],
])('ZFL-12 AK2: with "%s" typed in a text should leave the key to the browser', (_, ...keys) => {
  const view = viewAt(stateAt('one', 2));

  const meanings = keys.map((key) => [
    writingKey(key),
    edgeKey(key, view),
    lookKey(key),
    isUndo(key),
    startsWriting(key),
  ]);

  const text = [null, null, null, false, true];
  expect(meanings).toEqual([text, text]);
});

it('ZFL-13: with Ctrl and Z should undo, but not with Alt, which types on some keyboards', () => {
  expect(isUndo(press('z', { ctrlKey: true }))).toBe(true);
  expect(isUndo(press('Z', { metaKey: true, shiftKey: true }))).toBe(true);
  expect(isUndo(press('z', { ctrlKey: true, altKey: true }))).toBe(false);
  expect(isUndo(press('z'))).toBe(false);
});

function stateAt(text: string, anchor: number, head = anchor): EditorState {
  const doc = docFrom(plainContent(text));
  return EditorState.create({ doc, selection: TextSelection.create(doc, anchor, head) });
}

// Positions: "one" ends at 4, "two" begins at 6 and ends at 9.
it.each([
  ['backspace at the start of a line', stateAt('one\ntwo', 6), -1, 'onetwo'],
  ['delete at the end of a line', stateAt('one\ntwo', 4), 1, 'onetwo'],
  ['backspace in an empty line', stateAt('one\n', 6), -1, 'one'],
] as const)('OBJ-01 AK4: with %s should remove only the break', (_name, state, direction, text) => {
  const doc = joinLines(state, direction)?.doc;

  expect(doc?.textBetween(0, doc.content.size, '\n')).toBe(text);
});

it.each([
  ['backspace at the very start', stateAt('one\ntwo', 1), -1],
  ['delete at the very end', stateAt('one\ntwo', 9), 1],
  ['backspace inside a word', stateAt('one\ntwo', 7), -1],
  ['something selected', stateAt('one\ntwo', 6, 8), -1],
] as const)('with %s should leave the key to the browser', (_name, state, direction) => {
  expect(joinLines(state, direction)).toBeNull();
});

/** The browser says whether the caret stands in the outermost line on the screen. */
function viewAt(state: EditorState, isAtEdge = true): Parameters<typeof edgeKey>[1] {
  return { state, endOfTextblock: () => isAtEdge };
}

it.each([
  ['ArrowUp', stateAt('one\ntwo', 2), 'up'],
  ['ArrowLeft', stateAt('one\ntwo', 1), 'left'],
  ['ArrowDown', stateAt('one\ntwo', 9), 'down'],
  ['ArrowRight', stateAt('one\ntwo', 9), 'right'],
] as const)(
  'OBJ-08 AK2: with %s at the edge of a text should lead out of it',
  (key, state, edge) => {
    expect(edgeKey(press(key), viewAt(state))).toBe(edge);
  },
);

// Positions: the first line ends at 5, the second begins at 7 and ends at 11.
it.each([
  ['left behind the last line', 'ArrowLeft', 11, 'left'],
  ['right before the first line', 'ArrowRight', 1, 'right'],
  ['left behind the first line', 'ArrowLeft', 5, null],
  ['right before the last line', 'ArrowRight', 7, null],
])('OBJ-08 AK2: with an arrow %s in Arabic should know the way out', (_name, key, at, edge) => {
  expect(edgeKey(press(key), viewAt(stateAt('سلام\nسلام', at)))).toBe(edge);
});

it.each([
  ['another line that way', press('ArrowDown'), viewAt(stateAt('one\ntwo', 2))],
  ['a wrapped line that way', press('ArrowDown'), viewAt(stateAt('one\ntwo', 9), false)],
  ['Shift, which selects', press('ArrowUp', { shiftKey: true }), viewAt(stateAt('one', 1))],
  ['something selected', press('ArrowLeft'), viewAt(stateAt('one', 1, 3))],
  ['another key', press('a'), viewAt(stateAt('one', 1))],
])('OBJ-08 AK2: with %s should stay in the text', (_name, key, view) => {
  expect(edgeKey(key, view)).toBeNull();
});

it.each([
  ['End', press('End'), 'move forward lineboundary'],
  ['Shift and Home', press('Home', { shiftKey: true }), 'extend backward lineboundary'],
  ['the left arrow', press('ArrowLeft'), 'move left character'],
  ['Ctrl and the right arrow', press('ArrowRight', { ctrlKey: true }), 'move right word'],
  ['⌘ and the right arrow', press('ArrowRight', { metaKey: true }), 'move right lineboundary'],
  ['the up arrow', press('ArrowUp'), 'move backward line'],
  ['Backspace', press('Backspace'), 'move backward character erases'],
  ['Alt and Delete', press('Delete', { altKey: true }), 'move forward word erases'],
])('OBJ-01 AK4: with %s should know what the caret does', (_name, key, expected) => {
  const step = caretStep(key);

  const words = [
    step?.alter,
    step?.direction,
    step?.granularity,
    step?.erases === true ? 'erases' : step?.erases,
  ];
  expect(words.filter(Boolean).join(' ')).toBe(expected);
});

it.each([
  ['Ctrl', press('a', { ctrlKey: true }), true],
  ['⌘', press('A', { metaKey: true }), true],
  ['nothing', press('a'), false],
  ['Ctrl and Shift', press('a', { ctrlKey: true, shiftKey: true }), false],
])('OBJ-01 AK4: with A and %s should know whether it marks everything', (_, key, expected) => {
  expect(marksAll(key)).toBe(expected);
});

it('with a letter should leave the caret alone', () => {
  expect(caretStep(press('a'))).toBeNull();
});

it.each([
  ['down at the only line', 'ArrowDown', { value: 'One', at: 1 }, 'down'],
  ['down with another line below', 'ArrowDown', { value: 'One\nTwo', at: 1 }, null],
  ['up with another line above', 'ArrowUp', { value: 'One\nTwo', at: 5 }, null],
  ['right behind the last character', 'ArrowRight', { value: 'One', at: 3 }, 'right'],
  ['right before it', 'ArrowRight', { value: 'One', at: 2 }, null],
  ['left before the first character', 'ArrowLeft', { value: 'One', at: 0 }, 'left'],
])(
  'OBJ-08: with an arrow %s should know the edge of a plain field',
  (_case, key, { value, at }, edge) => {
    const field = { value, selectionStart: at, selectionEnd: at };

    expect(plainEdgeKey(press(key), field, 'ltr')).toBe(edge);
  },
);

it.each([
  ['left behind the last character', 'ArrowLeft', 4, 'left'],
  ['left before the first character', 'ArrowLeft', 0, null],
  ['right before the first character', 'ArrowRight', 0, 'right'],
  ['right behind the last character', 'ArrowRight', 4, null],
])('OBJ-08: with an arrow %s in Arabic should know the edge', (_case, key, at, edge) => {
  const field = { value: 'سلام', selectionStart: at, selectionEnd: at };

  expect(plainEdgeKey(press(key), field, 'rtl')).toBe(edge);
});

it.each([
  ['Ctrl and B', press('b', { ctrlKey: true }), { type: 'bold' }],
  ['⌘ and I', press('i', { metaKey: true }), { type: 'italic' }],
  ['Ctrl and U with Caps Lock', press('U', { ctrlKey: true }), { type: 'underline' }],
  ['Ctrl, Shift and X', shifted('X', 'KeyX'), { type: 'strike' }],
  ['Ctrl, Shift and 7 in German', shifted('/', 'Digit7'), { type: 'list', list: 'number' }],
  ['Ctrl, Shift and 8', shifted('*', 'Digit8'), { type: 'list', list: 'bullet' }],
  ['Ctrl, Shift and 9', shifted('(', 'Digit9'), { type: 'list', list: 'check' }],
  ['Ctrl, Alt and Enter', press('Enter', { ctrlKey: true, altKey: true }), { type: 'tick' }],
  ['Ctrl and K', press('k', { ctrlKey: true }), 'link'],
  ['B alone', press('b'), null],
  ['AltGr and B, which types', press('”', { ctrlKey: true, altKey: true }, true), null],
  ['Ctrl and Enter, which leads on', press('Enter', { ctrlKey: true }), null],
])('OBJ-01 AK3: with %s should know what it does to the text', (_name, key, command) => {
  expect(lookKey(key)).toEqual(command);
});

function shifted(key: string, code: string) {
  return press(key, { code, ctrlKey: true, shiftKey: true });
}
