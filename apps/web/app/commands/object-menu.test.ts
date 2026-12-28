import { expect, it } from 'vitest';
import type { ObjectAction } from '../selection/object-action';
import { commands } from '.';
import { isAvailable, type CommandContext } from './command';
import { objectMenu, type MenuEntry } from './object-menu';

const onBoard: CommandContext = {
  mayEdit: true,
  mayComment: true,
  mayExport: true,
  hasSelection: false,
  hasMovable: false,
  canConnect: false,
  canFollow: false,
  canArrange: false,
  canPoint: false,
  canStartRound: true,
  showsPointers: true,
  offered: new Set(['paste']),
  idle: new Set(),
};
const everywhere: ObjectAction[] = [
  'assign',
  'assign_me',
  'clear_contents',
  'copy',
  'copy_link',
  'copy_style',
  'cut',
  'duplicate',
  'frame_selection',
  'hide_from_others',
  'lock',
  'measures',
  'paste',
  'paste_style',
  'protect',
  'report',
  'select_similar',
  'to_back',
  'to_bottom',
  'to_front',
  'to_top',
];
const chosen = { ...onBoard, hasSelection: true, hasMovable: true };
const onNote: CommandContext = {
  ...chosen,
  canConnect: true,
  canFollow: true,
  offered: new Set([...everywhere, 'convert_shape']),
};
const onNotes: CommandContext = {
  ...chosen,
  canArrange: true,
  canConnect: true,
  offered: new Set([...everywhere, 'even_sizes', 'free_sizes', 'grid', 'group', 'stack']),
};
const onConnector: CommandContext = {
  ...chosen,
  offered: new Set([
    ...everywhere,
    'add_caption',
    'choose_caption',
    'bend',
    'choose_end',
    'choose_start',
    'insert_step',
    'loosen_ends',
    'reverse',
  ]),
};

const labelOf = (entry: MenuEntry) => ('submenu' in entry ? `${entry.submenu} >` : entry.name);
const labels = (context: CommandContext) =>
  objectMenu(context, 'expert').map((section) => section.map(labelOf));
const inside = (entry: MenuEntry) =>
  'submenu' in entry ? entry.parts.flat().map(({ name }) => name) : [entry.name];

it('BAR-03 AK1: with a note should offer the usual at once and the rest one step further', () => {
  expect(labels(onNote)).toEqual([
    ['duplicate', 'edit >'],
    ['comment', 'connect', 'assign >', 'follow >'],
    ['arrange >', 'lock', 'move'],
    ['several', 'more >'],
    ['delete'],
  ]);
});

it('ZFL-08 AK8: with several objects should offer to group them before everything else', () => {
  expect(labels(onNotes)[0]).toEqual(['group', 'duplicate', 'edit >']);
});

it('ZFL-08 AK8: with a group should offer to take it apart before everything else', () => {
  const offered = new Set<ObjectAction>([...everywhere, 'ungroup']);

  expect(labels({ ...chosen, offered })[0]).toEqual(['ungroup', 'duplicate', 'edit >']);
});

it.each([
  ['the board', onBoard],
  ['a note', onNote],
  ['several notes', onNotes],
  [
    'a group and a note',
    { ...onNotes, offered: new Set([...onNotes.offered, 'ungroup' as const]) },
  ],
  ['a connector', onConnector],
])('BAR-03 AK1: with %s should stay short and leave nothing out', (_name, context) => {
  const entries = objectMenu(context, 'simple').flat();

  const expected = commands.filter(
    (command) =>
      command.menu !== undefined &&
      isAvailable(command, context) &&
      !(command.menu === 'board' && context.hasSelection),
  );
  expect(entries.length).toBeLessThanOrEqual(12);
  expect(entries.flatMap(inside).toSorted()).toEqual(expected.map(({ name }) => name).toSorted());
});

it('BAR-03 AK1: with an object selected should leave out what concerns the board', () => {
  const names = (context: CommandContext) => objectMenu(context, 'expert').flat().flatMap(inside);

  expect(names(onNote)).not.toContain('show_all');
  expect(names(onBoard)).toContain('show_all');
});

it('PER-03: with the simple level should keep further commands under "More"', () => {
  const more = objectMenu(onNote, 'simple')
    .flat()
    .find((entry) => 'submenu' in entry && entry.submenu === 'more');

  expect(more === undefined ? [] : inside(more)).toEqual(
    expect.arrayContaining(['export', 'copy_style']),
  );
});

it('with only one command in a menu of its own should show the command instead', () => {
  expect(labels(onBoard)[0]).toEqual(['paste']);
});
