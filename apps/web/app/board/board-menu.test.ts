import type { BoardDetails } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { boardMenu, type BoardMenuContext } from './board-menu';
import { meOf, signedIn } from '../session/test-support';

vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const owner = { id: 'mira', name: 'Mira', color: 'ocean', label: null } as const;
const board = {
  exportRight: 'view',
  isVisit: false,
  place: { type: 'personal', owner },
  startView: null,
} as const satisfies Partial<BoardDetails>;
const usual: BoardMenuContext = {
  board,
  right: 'full',
  role: 'member',
  person: 'mira',
  mayShare: true,
  unread: 0,
  header: 'wide',
  canFillScreen: true,
  isTouch: false,
};

function menu(changes: Partial<BoardMenuContext> = {}) {
  const context = { ...usual, ...changes };
  signedIn.value = meOf({ role: context.role });
  return boardMenu(context);
}

/** Every action, wherever it stands. */
const actionsOf = (sections: ReturnType<typeof menu>) =>
  sections.flat().flatMap((entry) => (typeof entry === 'string' ? [entry] : entry.parts.flat()));

beforeEach(() => {
  signedIn.value = meOf({ role: 'member' });
});

it('BRD-08 AK1: with full access should group everything under four entries', () => {
  expect(menu()).toEqual([
    [
      {
        submenu: 'board',
        parts: [['new', 'duplicate', 'move'], ['favorite', 'details'], ['settings']],
      },
      {
        submenu: 'view',
        parts: [['start'], ['show_comments', 'pointers', 'grid'], ['full_screen']],
      },
      { submenu: 'past', parts: [['versions', 'deleted', 'events']] },
      {
        submenu: 'files',
        parts: [
          ['export', 'print'],
          ['file', 'template'],
        ],
      },
    ],
    ['my_space', 'help'],
  ]);
});

it('BRD-08 AK1: with the right to view should offer only what changes nothing for others', () => {
  const sections = menu({ right: 'view', person: 'emil', mayShare: false });

  expect(sections).toEqual([
    [
      {
        submenu: 'board',
        parts: [['new', 'duplicate'], ['favorite', 'details'], ['settings']],
      },
      { submenu: 'view', parts: [['show_comments', 'pointers'], ['full_screen']] },
      'events',
      { submenu: 'files', parts: [['export', 'print'], ['file']] },
    ],
    ['my_space', 'help'],
  ]);
});

it.each([
  [
    'guest',
    [
      ...['favorite', 'settings', 'show_comments', 'pointers', 'grid'],
      ...['full_screen', 'versions', 'deleted', 'export', 'print', 'file', 'my_space', 'help'],
    ],
  ],
  [
    'link_guest',
    [
      ...['settings', 'show_comments', 'pointers', 'grid', 'full_screen'],
      ...['versions', 'deleted', 'export', 'print', 'file', 'my_space', 'help'],
    ],
  ],
] as const)(
  'BRD-08 AK1: with the role %s and the right to edit should leave out everything that needs an account of its own',
  (role, expected) => {
    const sections = menu({ role, right: 'edit', person: 'lotte', mayShare: false });

    expect(actionsOf(sections)).toEqual(expected);
  },
);

it('ZUG-11 AK2: with the export limited to editing should offer a viewer nothing that takes the whole board along', () => {
  const limited = { ...board, exportRight: 'edit' } as const;

  const viewer = actionsOf(menu({ board: limited, right: 'view', person: 'emil' }));
  const editor = actionsOf(menu({ board: limited, right: 'edit', person: 'emil' }));

  const taking = ['duplicate', 'export', 'print', 'file'] as const;
  expect(viewer.filter((action) => ['template', ...taking].includes(action))).toEqual([]);
  expect(editor).toEqual(expect.arrayContaining([...taking]));
});

it('ZUG-10 AK5: with a visit of the administration should offer nothing that takes the board along or changes it as a whole', () => {
  const sections = menu({
    board: { ...board, isVisit: true },
    role: 'admin',
    right: 'edit',
    person: 'jonas',
  });

  expect(actionsOf(sections)).toEqual([
    ...['new', 'details', 'settings', 'show_comments', 'pointers', 'grid', 'full_screen', 'events'],
    ...['my_space', 'help'],
  ]);
});

it('ZUG-08 AK4: with full access to the personal board of somebody else should not offer to move it', () => {
  expect(actionsOf(menu({ person: 'jonas' }))).not.toContain('move');
});

it('ZFL-02 AK6: with a start view set should also offer to remove it', () => {
  const startView = { center: { x: 0, y: 0 }, zoom: 1 };

  const sections = menu({ board: { ...board, startView } });

  expect(actionsOf(sections)).toEqual(expect.arrayContaining(['start', 'no_start']));
});

it('BRD-08 AK3: with a device that cannot fill the screen should not offer it', () => {
  expect(actionsOf(menu({ canFillScreen: false }))).not.toContain('full_screen');
});

it.each([
  ['narrow', ['comments', 'search', 'outline', 'people', 'share']],
  ['medium', ['search', 'outline']],
] as const)(
  'BAR-06 AK3: with a %s header should begin with what it has no room for',
  (header, expected) => {
    expect(menu({ header })[0]).toEqual(expected);
  },
);

it('with a touch screen should offer the search for commands, which others open with a key', () => {
  expect(actionsOf(menu({ isTouch: true }))).toContain('commands');
  expect(actionsOf(menu())).not.toContain('commands');
});
