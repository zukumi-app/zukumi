import { expect, it } from 'vitest';
import { commandOf, commands } from '.';
import { isAvailable, isIdle, type CommandContext } from './command';

const nothing: CommandContext = {
  mayEdit: false,
  mayComment: false,
  mayExport: false,
  canPoint: false,
  hasSelection: false,
  hasMovable: false,
  canConnect: false,
  canFollow: false,
  canArrange: false,
  canStartRound: false,
  showsPointers: true,
  offered: new Set(),
  idle: new Set(),
};

it('OBJ-04 AK13: with a command without an effect should show it, but not let it be chosen', () => {
  const only: CommandContext['offered'] = new Set(['reverse']);
  const context = { ...nothing, offered: only, idle: only };

  const shown = commands.filter((command) => isAvailable(command, context));

  expect(shown.filter((command) => isIdle(command, context)).map(({ name }) => name)).toEqual([
    'reverse',
  ]);
});

const namesFor = (context: CommandContext) =>
  commands.filter((command) => isAvailable(command, context)).map(({ name }) => name);

it('PER-11 AK2: with a board that may only be read should offer nothing that changes it', () => {
  const offered = namesFor({ ...nothing, hasSelection: true, hasMovable: true });

  expect(offered).toEqual(expect.arrayContaining(['select', 'hand', 'show_all', 'select_all']));
  expect(offered).not.toEqual(
    expect.arrayContaining([expect.stringMatching(/^(note|shape|undo|delete|move|lock|paste)$/)]),
  );
});

it.each([
  ['comment', { mayEdit: true }, false],
  ['comment', { mayComment: true }, true],
  ['delete', { mayEdit: true }, false],
  ['delete', { mayEdit: true, hasMovable: true }, true],
  ['show_selection', {}, false],
  ['show_selection', { hasSelection: true }, true],
  ['export', { mayEdit: true, hasSelection: true }, false],
  ['export', { mayExport: true }, true],
  ['sort', { mayEdit: true, hasMovable: true }, false],
  ['laser', { mayEdit: true }, false],
  ['laser', { canPoint: true }, true],
  ['sort', { mayEdit: true, canArrange: true }, true],
  ['follow_right', { mayEdit: true, canConnect: true }, false],
  ['follow_right', { canFollow: true }, true],
  ['hidden_writing', { mayEdit: true }, false],
  ['hidden_writing', { canStartRound: true }, true],
  ['group', { mayEdit: true }, false],
  ['group', { offered: new Set(['group'] as const) }, true],
  ['lock', { offered: new Set(['unlock'] as const) }, true],
] as const)('with %s and %o should offer it: %s', (name, change, isOffered) => {
  expect(isAvailable(commandOf[name], { ...nothing, ...change })).toBe(isOffered);
});
