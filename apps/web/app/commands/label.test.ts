import { expect, it } from 'vitest';
import type { ObjectAction } from '../selection/object-action';
import type { CommandContext } from './command';
import { labelKeyOf } from './label';

const contextWith = (...offered: ObjectAction[]): CommandContext => ({
  mayEdit: true,
  mayComment: true,
  mayExport: true,
  canPoint: true,
  hasSelection: true,
  hasMovable: true,
  canConnect: false,
  canFollow: false,
  canArrange: false,
  canStartRound: false,
  showsPointers: true,
  offered: new Set(offered),
  idle: new Set(),
});

it.each([
  ['something that can be locked', contextWith('lock'), 'selection.lock'],
  ['only locked objects', contextWith('unlock'), 'selection.unlock'],
] as const)('ZFL-09 AK1: with %s should say what the lock does now', (_case, context, key) => {
  expect(labelKeyOf('lock', context)).toBe(key);
});

it.each([
  ['notes somebody else takes care of', contextWith('assign_me'), 'assign.me'],
  ['only own notes', contextWith('release_me'), 'assign.releaseMe'],
] as const)('OBJ-09 AK4: with %s should say what the command does now', (_case, context, key) => {
  expect(labelKeyOf('assign_me', context)).toBe(key);
});

it('with any other command should use its own text', () => {
  expect(labelKeyOf('duplicate', contextWith('duplicate'))).toBe('commands.duplicate');
});

it.each([
  ['something that can be protected', contextWith('protect'), 'selection.protect'],
  ['only protected objects', contextWith('unprotect'), 'selection.unprotect'],
] as const)('ZFL-09: with %s should say what protecting does now', (_case, context, key) => {
  expect(labelKeyOf('protect', context)).toBe(key);
});

it.each([
  ['something to hide', contextWith('hide_from_others'), 'selection.hide'],
  ['something hidden', contextWith('show_to_others'), 'selection.show'],
] as const)('WRK-13 AK1: with %s should say what others will see', (_case, context, key) => {
  expect(labelKeyOf('hide_from_others', context)).toBe(key);
});

it.each([
  ['shown', true, 'board.pointers.hide'],
  ['hidden', false, 'board.pointers.show'],
] as const)(
  'ZUS-02 AK3: with the pointers of others %s should say what comes next',
  (_case, showsPointers, key) => {
    expect(labelKeyOf('pointers', { ...contextWith(), showsPointers })).toBe(key);
  },
);
