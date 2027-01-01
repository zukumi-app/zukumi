import { expect, it } from 'vitest';
import { changeableCommands, pressedChord, problemOf, withKeys } from './changing-keys';
import { keysFor } from './own-keys';

const chord = (key: string, change = {}) => ({
  key,
  mod: false,
  shift: false,
  alt: false,
  ...change,
});
const mod = { mod: true };

function press(key: string, change = {}) {
  const none = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
  return { key, code: '', isComposing: false, ...none, ...change };
}

it.each([
  ['Ctrl+W', chord('w', mod), false, 'browser'],
  ['F5', chord('F5'), false, 'browser'],
  ['⌘Q', chord('q', mod), true, 'system'],
  ['⌘⇧4', chord('4', { ...mod, shift: true }), true, 'system'],
  ['Ctrl+B', chord('b', mod), false, 'writing'],
  ['Ctrl+Shift+7', chord('7', { ...mod, shift: true }), false, 'writing'],
  ['Escape', chord('Escape'), false, 'board'],
  ['Ctrl+C', chord('c', mod), false, 'board'],
])('PER-05 AK1: with %s should refuse it as reserved', (_case, keys, isMac, by) => {
  expect(problemOf(keys, 'note', {}, isMac)).toEqual({ type: 'reserved', by });
});

it('PER-05 AK1: with keys of another command should name that command', () => {
  expect(problemOf(chord('d', mod), 'note', {}, false)).toEqual({
    type: 'taken',
    command: 'duplicate',
  });
  expect(problemOf(chord('d', mod), 'note', { duplicate: null }, false)).toBeNull();
  expect(problemOf(chord('d', mod), 'duplicate', {}, false)).toBeNull();
});

it('PER-05 AK1: with keys taken over should leave the other command without any', () => {
  const own = withKeys({}, 'note', chord('d', mod));

  expect(own).toEqual({ note: chord('d', mod), duplicate: null });
  expect(keysFor('duplicate', own)).toEqual([]);
});

it('PER-05 AK1: with the usual keys chosen again should store nothing for the command', () => {
  expect(withKeys({ note: chord('j') }, 'note', chord('n'))).toEqual({});
});

it('PER-05 AK1: with several usual keys back should leave none of them to another command', () => {
  const taken = withKeys({}, 'note', chord('1', { alt: true }));

  const own = withKeys(taken, 'show_all', chord('1', { shift: true }));

  expect(own).toEqual({ note: null });
  expect(keysFor('show_all', own)).toHaveLength(2);
});

it.each([
  ['a letter with Shift', press('J', { shiftKey: true }), chord('j', { shift: true })],
  ['a sign that needs Shift', press('?', { shiftKey: true }), chord('?')],
  ['Alt and a digit', press('¡', { altKey: true, code: 'Digit1' }), chord('1', { alt: true })],
  ['Ctrl on its own', press('Control', { ctrlKey: true }), null],
  ['a dead key', press('Dead'), 'unusable'],
  ['AltGr', press('@', { ctrlKey: true, altKey: true }), 'unusable'],
  ['an umlaut', press('ö'), 'unusable'],
])('PER-05 AK1: with %s pressed should record it as agreed', (_case, input, recorded) => {
  expect(pressedChord(input, false)).toEqual(recorded);
});

it('PER-05: with the fixed keys should not offer to change them', () => {
  const names = changeableCommands.map(({ name }) => name);

  expect(names).toEqual(expect.arrayContaining(['note', 'undo', 'show_all', 'palette']));
  expect(names).not.toEqual(
    expect.arrayContaining([expect.stringMatching(/^(delete|cancel|copy)$/)]),
  );
});
