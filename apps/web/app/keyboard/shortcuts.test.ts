import { expect, it } from 'vitest';
import { commands } from '../commands';
import type { BoardAction } from '../commands/command';
import { matchesChord, type KeyInput } from '../commands/key-chord';
import { actionFor as find, holdsRoom, isViewKey, type KeySituation } from './shortcuts';
import { shownKeys } from './shown-shortcuts';

const canvas: KeySituation = {
  isMac: false,
  focus: 'canvas',
  canFollowFromField: false,
  typesIntoSelection: false,
  singleKeys: true,
  ownKeys: {},
};

const actionFor = (key: KeyInput, situation: KeySituation): BoardAction | null =>
  find(key, situation)?.action ?? null;

function press(key: string, change: Partial<KeyInput> = {}): KeyInput {
  return {
    key,
    code: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    isComposing: false,
    ...change,
  };
}

const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };

it.each([
  ['N', press('n'), { type: 'tool', tool: 'note' }],
  ['N with caps lock', press('N'), { type: 'tool', tool: 'note' }],
  ['Ctrl+Z', press('z', ctrl), { type: 'undo' }],
  ['Ctrl+Shift+Z', press('Z', { ...ctrl, ...shift }), { type: 'redo' }],
  ['Ctrl+Y', press('y', ctrl), { type: 'redo' }],
  ['Ctrl+Plus on a German keyboard', press('+', ctrl), { type: 'zoom_in' }],
  ['Ctrl+= on an English keyboard', press('=', ctrl), { type: 'zoom_in' }],
  [
    'Shift+1, a "!" on most keyboards',
    press('!', { ...shift, code: 'Digit1' }),
    { type: 'show_all' },
  ],
  ['?', press('?', shift), { type: 'help' }],
  ['an arrow', press('ArrowLeft'), { type: 'nudge', dx: -1, dy: 0 }],
  ['Shift with an arrow', press('ArrowDown', shift), { type: 'nudge', dx: 0, dy: 10 }],
  ['Shift+Tab', press('Tab', shift), { type: 'focus_previous' }],
  ['the menu key', press('ContextMenu'), { type: 'menu' }],
])('ZFL-12 AK1: with %s on the canvas should act', (_case, key, action) => {
  expect(actionFor(key, canvas)).toEqual(action);
});

it.each([
  ['⌘Z', press('z', { metaKey: true }), { type: 'undo' }],
  ['⌃Enter', press('Enter', ctrl), { type: 'menu' }],
  ['Ctrl+Z', press('z', ctrl), null],
  ['⌘Y, which belongs to the browser', press('y', { metaKey: true }), null],
])('ZFL-12 AK1: with %s on a Mac should follow the system', (_case, key, action) => {
  expect(actionFor(key, { ...canvas, isMac: true })).toEqual(action);
});

it.each(['field', 'dialog'] as const)(
  'ZFL-12 AK1: with the focus in a %s should not act',
  (focus) => {
    expect(actionFor(press('n'), { ...canvas, focus })).toBeNull();
    expect(actionFor(press('z', ctrl), { ...canvas, focus })).toBeNull();
  },
);

it.each([
  ['ArrowRight', 'right'],
  ['ArrowDown', 'bottom'],
  ['ArrowLeft', 'left'],
  ['ArrowUp', 'top'],
])('OBJ-04 AK14: with Ctrl or ⌘ and %s should continue to this side', (key, side) => {
  const onMac = { ...canvas, isMac: true };

  expect(actionFor(press(key, ctrl), canvas)).toEqual({ type: 'follow', side });
  expect(actionFor(press(key, { metaKey: true }), onMac)).toEqual({ type: 'follow', side });
});

it('OBJ-04 AK14: with the field of a new object still empty should continue from there', () => {
  const empty = { ...canvas, focus: 'field', canFollowFromField: true } as const;

  expect(actionFor(press('ArrowRight', ctrl), empty)).toEqual({ type: 'follow', side: 'right' });
  expect(actionFor(press('ArrowUp', { ...ctrl, ...shift }), empty)).toBeNull();
  expect(actionFor(press('n'), empty)).toBeNull();
});

it('OBJ-04 AK14: with text around the caret should leave Ctrl and the arrows to it', () => {
  expect(actionFor(press('ArrowRight', ctrl), { ...canvas, focus: 'field' })).toBeNull();
});

it('SVE-01 AK2: with the focus in a text should still open the search, but not in a dialog', () => {
  expect(actionFor(press('f', ctrl), { ...canvas, focus: 'field' })).toEqual({ type: 'search' });
  expect(actionFor(press('f', ctrl), { ...canvas, focus: 'dialog' })).toBeNull();
});

it.each([
  ['⌘S on a Mac', press('s', { metaKey: true }), true],
  ['Ctrl+S elsewhere', press('s', ctrl), false],
])('SVE-05 AK5: with %s should export, also in the middle of a text', (_case, key, isMac) => {
  expect(actionFor(key, { ...canvas, isMac })).toEqual({ type: 'export' });
  expect(actionFor(key, { ...canvas, isMac, focus: 'field' })).toEqual({ type: 'export' });
});

it('SVE-01 AK2: with a single letter chosen for the search should type it in a text', () => {
  const chord = { key: 'q', mod: false, shift: false, alt: false };
  const chosen = { ...canvas, ownKeys: { search: chord } };

  expect(actionFor(press('q'), chosen)).toEqual({ type: 'search' });
  expect(actionFor(press('q'), { ...chosen, focus: 'field' })).toBeNull();
});

it('ZFL-12 AK1: with the focus on a button should leave Enter and Delete to it but know the tools', () => {
  const button = { ...canvas, focus: 'control' } as const;

  expect(actionFor(press('Enter'), button)).toBeNull();
  expect(actionFor(press('Delete'), button)).toBeNull();
  expect(actionFor(press('n'), button)).toEqual({ type: 'tool', tool: 'note' });
});

it.each([
  ['Ctrl+Plus', '+', 'zoom_in'],
  ['Ctrl+Minus', '-', 'zoom_out'],
  ['Ctrl+0', '0', 'zoom_reset'],
] as const)(
  'ZFL-12 AK1: with %s should zoom the board only from the canvas, otherwise the browser',
  (_case, key, type) => {
    expect(actionFor(press(key, ctrl), canvas)).toEqual({ type });
    expect(actionFor(press(key, ctrl), { ...canvas, focus: 'control' })).toBeNull();
    expect(actionFor(press(key, ctrl), { ...canvas, focus: 'field' })).toBeNull();
  },
);

it.each(['[', ']', '{', '}', '|', '@', '\\', '~', '€'])(
  'ZFL-12 AK2: with "%s" typed with Alt or AltGr should never act',
  (letter) => {
    expect(actionFor(press(letter, { altKey: true }), canvas)).toBeNull();
    expect(actionFor(press(letter, { altKey: true, ctrlKey: true }), canvas)).toBeNull();
  },
);

it('with one note selected by the pointer should leave characters to its text', () => {
  const selected = { ...canvas, typesIntoSelection: true };

  expect(actionFor(press('n'), selected)).toBeNull();
  expect(actionFor(press('!', { ...shift, code: 'Digit1' }), selected)).toBeNull();
  expect(actionFor(press('¡', { altKey: true, code: 'Digit1' }), selected)).toEqual({
    type: 'show_all',
  });
  expect(actionFor(press('z', ctrl), selected)).toEqual({ type: 'undo' });
  expect(actionFor(press('Delete'), selected)).toEqual({ type: 'delete' });
});

it('with single keys switched off should still know combinations', () => {
  const off = { ...canvas, singleKeys: false };

  expect(actionFor(press('n'), off)).toBeNull();
  expect(actionFor(press('?', shift), off)).toBeNull();
  expect(actionFor(press('a', ctrl), off)).toEqual({ type: 'select_all' });
});

it('with an input method composing should not act', () => {
  expect(actionFor(press('n', { isComposing: true }), canvas)).toBeNull();
});

it.each([
  ['redo', true, ['⌘', '⇧', 'Z']],
  ['redo', false, ['Control', 'Shift', 'Z']],
  ['zoom_out', false, ['Control', '−']],
  ['move', false, []],
] as const)('ZFL-12: with the keys of %s, on a Mac: %s, should show %j', (name, isMac, keys) => {
  expect(shownKeys(name, {}, isMac)).toEqual(keys);
});

it.each([
  ['the canvas', {}, true],
  ['a button', { focus: 'control' }, true],
  ['a field', { focus: 'field' }, false],
  ['a dialog', { focus: 'dialog' }, false],
  ['a selected note that takes the letter', { typesIntoSelection: true }, false],
  ['single keys switched off', { singleKeys: false }, false],
] as const)('ZFL-14: with R held on %s (%j) should make room: %s', (_case, change, isHeld) => {
  expect(holdsRoom(press('r'), { ...canvas, ...change })).toBe(isHeld);
});

it('ZFL-14: with other keys for the rectangle should still make room with R', () => {
  expect(holdsRoom(press('r'), { ...canvas, ownKeys: { rectangle: null } })).toBe(true);
  expect(holdsRoom(press('r', ctrl), canvas)).toBe(false);
});

it('ZFL-12: with R should wait for the release, with O act at once', () => {
  expect(find(press('r'), canvas)).toMatchObject({
    action: { type: 'shape', variant: 'rectangle' },
    actsOnRelease: true,
  });
  expect(find(press('o'), canvas)).toMatchObject({
    action: { type: 'shape', variant: 'ellipse' },
    actsOnRelease: false,
  });
});

it('ZFL-12 AK2: with AltGr and a digit should type instead of moving the view', () => {
  const altGr = press('²', { altKey: true, ctrlKey: true, code: 'Digit2' });

  expect(actionFor(altGr, canvas)).toBeNull();
  expect(isViewKey(altGr)).toBe(false);
  expect(isViewKey(press('“', { altKey: true, code: 'Digit2' }))).toBe(true);
});

const mod = (isMac: boolean) => (isMac ? { metaKey: true } : ctrl);
const alt = { altKey: true };

const toolKeys: [string, KeyInput][] = [
  ['select', press('v', { code: 'KeyV' })],
  ['hand', press('h', { code: 'KeyH' })],
  ['note', press('n', { code: 'KeyN' })],
  ['comment', press('c', { code: 'KeyC' })],
  ['text', press('t', { code: 'KeyT' })],
  ['shape', press('s', { code: 'KeyS' })],
  ['connector', press('l', { code: 'KeyL' })],
  ['laser', press('L', { ...shift, code: 'KeyL' })],
  ['pen', press('p', { code: 'KeyP' })],
  ['marker', press('P', { ...shift, code: 'KeyP' })],
  ['eraser', press('e', { code: 'KeyE' })],
  ['frame', press('f', { code: 'KeyF' })],
  ['map', press('m', { code: 'KeyM' })],
  ['rectangle', press('r', { code: 'KeyR' })],
  ['ellipse', press('o', { code: 'KeyO' })],
];

function editingKeys(isGerman: boolean, isMac: boolean): [string, KeyInput][] {
  return [
    ['undo', press('z', { ...mod(isMac), code: isGerman ? 'KeyY' : 'KeyZ' })],
    ['redo', press('Z', { ...mod(isMac), ...shift, code: isGerman ? 'KeyY' : 'KeyZ' })],
    ['select_all', press('a', { ...mod(isMac), code: 'KeyA' })],
    ['duplicate', press('d', { ...mod(isMac), code: 'KeyD' })],
    ['group', press('g', { ...mod(isMac), code: 'KeyG' })],
    ['ungroup', press('G', { ...mod(isMac), ...shift, code: 'KeyG' })],
    ['to_front', press('ArrowUp', { ...mod(isMac), ...shift, code: 'ArrowUp' })],
    ['to_back', press('ArrowDown', { ...mod(isMac), ...shift, code: 'ArrowDown' })],
    ['follow_right', press('ArrowRight', { ...mod(isMac), code: 'ArrowRight' })],
    ['follow_bottom', press('ArrowDown', { ...mod(isMac), code: 'ArrowDown' })],
    ['follow_left', press('ArrowLeft', { ...mod(isMac), code: 'ArrowLeft' })],
    ['follow_top', press('ArrowUp', { ...mod(isMac), code: 'ArrowUp' })],
    ['to_top', press('PageUp', { code: 'PageUp' })],
    ['to_bottom', press('PageDown', { code: 'PageDown' })],
    ['lock', press('L', { ...mod(isMac), ...shift, code: 'KeyL' })],
    ['assign_me', press('M', { ...mod(isMac), ...shift, code: 'KeyM' })],
    ['delete', press('Delete', { code: 'Delete' })],
    ['delete', press('Backspace', { code: 'Backspace' })],
    ['open', press('Enter', { code: 'Enter' })],
    ['open', press('F2', { code: 'F2' })],
  ];
}

function viewKeys(isGerman: boolean, isMac: boolean): [string, KeyInput][] {
  const altOne = isMac ? '¡' : '1';
  const altTwoOnMac = isGerman ? '“' : '™';
  const altTwo = isMac ? altTwoOnMac : '2';
  return [
    [
      'zoom_in',
      isGerman
        ? press('+', { ...mod(isMac), code: 'BracketRight' })
        : press('+', { ...mod(isMac), ...shift, code: 'Equal' }),
    ],
    ['zoom_out', press('-', { ...mod(isMac), code: isGerman ? 'Slash' : 'Minus' })],
    ['zoom_reset', press('0', { ...mod(isMac), code: 'Digit0' })],
    ['show_all', press('!', { ...shift, code: 'Digit1' })],
    ['show_all', press(altOne, { ...alt, code: 'Digit1' })],
    ['show_selection', press(isGerman ? '"' : '@', { ...shift, code: 'Digit2' })],
    ['show_selection', press(altTwo, { ...alt, code: 'Digit2' })],
    ['focus_next', press('Tab', { code: 'Tab' })],
    ['focus_previous', press('Tab', { ...shift, code: 'Tab' })],
    ['next_area', press('F6', { code: 'F6' })],
    ['menu', press('F10', { ...shift, code: 'F10' })],
    ['cancel', press('Escape', { code: 'Escape' })],
    ['help', press('?', { ...shift, code: isGerman ? 'Minus' : 'Slash' })],
    ['palette', press('k', { ...mod(isMac), code: 'KeyK' })],
    ['search', press('f', { ...mod(isMac), code: 'KeyF' })],
    ['export', press('s', { ...mod(isMac), code: 'KeyS' })],
    ['print', press('p', { ...mod(isMac), code: 'KeyP' })],
  ];
}

/** What the keys of the list produce. Only the layouts differ, the action has to be the same. */
function keysOf(layout: 'de' | 'en', isMac: boolean): [string, KeyInput][] {
  const isGerman = layout === 'de';
  return [...toolKeys, ...editingKeys(isGerman, isMac), ...viewKeys(isGerman, isMac)];
}

const systems = [
  ['de', true],
  ['de', false],
  ['en', true],
  ['en', false],
] as const;
const everyKey = systems.flatMap(([layout, isMac]) =>
  keysOf(layout, isMac).map(
    ([name, key]) => [name, `${layout}, ${isMac ? 'Mac' : 'Windows'}`, key, isMac] as const,
  ),
);

it.each(everyKey)('ZFL-12 AK1: with the keys of %s on %s should mean one thing', (...given) => {
  const [name, , key, isMac] = given;

  const found = commands.filter(({ keys, also = [] }) =>
    [...keys, ...also].some((chord) => matchesChord(chord, key, isMac)),
  );

  expect(found.map((command) => command.name)).toEqual([name]);
});

it.each(['canvas', 'field', 'control'] as const)(
  'BAR-04 AK2: with F6 and the focus on a %s should lead to the next area',
  (focus) => {
    const found = actionFor(press('F6', { code: 'F6' }), { ...canvas, focus });

    expect(found).toEqual({ type: 'next_area' });
  },
);

const clipboard = [
  ['copy', 'c'],
  ['cut', 'x'],
  ['paste', 'v'],
] as const;

it.each(clipboard)('ZFL-16 AK2: with the keys of %s should leave them to the browser', (_, key) => {
  expect(actionFor(press(key, ctrl), canvas)).toBeNull();
  expect(actionFor(press(key, { metaKey: true }), { ...canvas, isMac: true })).toBeNull();
});

it('ZFL-12 AK1: with a new shortcut should ask for its keys in this test', () => {
  const tested = new Set<string>([
    ...keysOf('en', false).map(([name]) => name),
    ...clipboard.map(([name]) => name),
  ]);

  const untested = commands.filter(({ name, keys }) => keys.length > 0 && !tested.has(name));

  expect(untested.map(({ name }) => name)).toEqual([]);
});

const ctrlY = { key: 'y', mod: true, shift: false, alt: false };

it('PER-05 AK1: with own keys for a command should use them instead of the usual ones', () => {
  const chosen = { ...canvas, ownKeys: { note: ctrlY } };

  expect(actionFor(press('y', ctrl), chosen)).toEqual({ type: 'tool', tool: 'note' });
  expect(actionFor(press('n'), chosen)).toBeNull();
  expect(shownKeys('note', chosen.ownKeys, false)).toEqual(['Control', 'Y']);
});

it('PER-05 AK1: with the keys of a command removed should do nothing', () => {
  expect(actionFor(press('n'), { ...canvas, ownKeys: { note: null } })).toBeNull();
});

it('PER-05 AK1: with keys stored for Escape should still cancel with Escape', () => {
  const chosen = { ...canvas, ownKeys: { cancel: ctrlY } };

  expect(actionFor(press('Escape'), chosen)).toEqual({ type: 'cancel' });
});

it.each(systems)(
  'ZFL-12 AK4: with a keyboard for "%s", on a Mac: %s, should reach every command that has keys',
  (layout, isMac) => {
    const situation = { ...canvas, isMac };
    const reached = new Set(
      keysOf(layout, isMac).flatMap(([name, key]) => {
        const action = JSON.stringify(actionFor(key, situation));
        return commands.some((each) => each.name === name && JSON.stringify(each.action) === action)
          ? [name]
          : [];
      }),
    );

    const missing = commands.filter(
      ({ name, keys, isLeftToBrowser }) =>
        keys.length > 0 && isLeftToBrowser !== true && !reached.has(name),
    );

    expect(missing.map(({ name }) => name)).toEqual([]);
  },
);

it('BAR-04 AK2: with the focus in a toolbar should leave the arrow keys to it', () => {
  expect(actionFor(press('ArrowLeft'), { ...canvas, focus: 'control' })).toBeNull();
});
