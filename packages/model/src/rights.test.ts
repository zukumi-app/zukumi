import { expect, it } from 'vitest';
import {
  can,
  mayControl,
  mayExport,
  mayModerate,
  type AccessInput,
  type BoardAction,
  type ModerationInput,
  type PersonRole,
  type Right,
} from './rights.ts';
import { effectiveRight } from './access.ts';
import { alice, bob } from './test-support/factories.ts';
import { pairsOf } from './typed-object.ts';

const place = { type: 'personal', owner: alice } as const;
const links = [null, 'view', 'comment', 'edit'] as const;

/** Somebody on the board of another person, with nothing that gives access. */
function rightWith(input: Partial<AccessInput> = {}): Right {
  return effectiveRight({
    account: { id: bob, role: 'member' },
    place,
    entry: null,
    link: null,
    isWorkshopOpen: false,
    projectEntry: null,
    hasReason: false,
    ...input,
  });
}

/** Rights by entry, one column each for no link and links to view, comment and edit. */
const forMembers = [
  [null, ['none', 'view', 'comment', 'edit']],
  // A ban also holds against links.
  ['none', ['none', 'none', 'none', 'none']],
  ['view', ['view', 'view', 'comment', 'edit']],
  ['comment', ['comment', 'comment', 'comment', 'edit']],
  ['edit', ['edit', 'edit', 'edit', 'edit']],
  ['full', ['full', 'full', 'full', 'full']],
] as const;
const forGuests = [...forMembers.slice(0, -1), ['full', ['edit', 'edit', 'edit', 'edit']]] as const;

const everyCombination = (
  [
    ['owner', forMembers],
    ['admin', forMembers],
    ['member', forMembers],
    ['guest', forGuests],
    // Without an account there is no entry.
    ['link_guest', forGuests.slice(0, 1)],
  ] as const
).flatMap(([role, rows]) =>
  rows.flatMap(([entry, expected]) =>
    links.map((link, column) => [role, entry, link, expected[column] ?? 'missing'] as const),
  ),
);

it.each(everyCombination)(
  'ZUG-10 AK1: with the role %s, the entry %s and a link to %s on the board of somebody else should give %s',
  (role, entry, link, expected) => {
    expect(rightWith({ account: { id: bob, role }, entry, link })).toBe(expected);
  },
);

it.each(
  (['owner', 'admin', 'member'] as const).flatMap((role) =>
    links.map((link) => [role, link] as const),
  ),
)(
  'ZUG-10 AK1: with the role %s and a link to %s on the own personal board should give full access',
  (role, link) => {
    expect(rightWith({ account: { id: alice, role }, link })).toBe('full');
  },
);

it('ZUG-10 AK1: with a lower entry on the own personal board should still give full access', () => {
  expect(rightWith({ account: { id: alice, role: 'member' }, entry: 'view' })).toBe('full');
});

it('ZUG-10 AK1: with a ban and a workshop open for editing should still give no access', () => {
  expect(rightWith({ entry: 'none', link: 'comment', isWorkshopOpen: true })).toBe('none');
});

it('ZUG-10 AK1: with a guest as owner should give at most the right to edit', () => {
  expect(rightWith({ account: { id: alice, role: 'guest' } })).toBe('edit');
});

it.each<[Right, Right]>([
  ['none', 'none'],
  ['view', 'view'],
  ['comment', 'edit'],
  ['edit', 'edit'],
  ['full', 'full'],
])(
  'WRK-04 AK10: with a workshop open for editing and the right %s should give %s',
  (entry, expected) => {
    expect(rightWith({ entry, isWorkshopOpen: true })).toBe(expected);
  },
);

it.each<PersonRole>(['guest', 'link_guest'])(
  'WRK-04 AK10: with a workshop open for editing should let a %s with a link to comment edit',
  (role) => {
    expect(rightWith({ account: { id: bob, role }, link: 'comment', isWorkshopOpen: true })).toBe(
      'edit',
    );
  },
);

const table: Record<BoardAction, readonly Right[]> = {
  view: ['view', 'comment', 'edit', 'full'],
  show_pointer: ['view', 'comment', 'edit', 'full'],
  vote: ['comment', 'edit', 'full'],
  react: ['comment', 'edit', 'full'],
  comment: ['comment', 'edit', 'full'],
  edit_objects: ['edit', 'full'],
  change_board: ['edit', 'full'],
  protect: ['full'],
  delete_comments: ['full'],
  manage_access: ['full'],
  change_settings: ['full'],
  delete_board: ['full'],
  see_history: ['edit', 'full'],
  erase_history: ['full'],
  save_template: ['full'],
};

it.each(pairsOf(table))(
  'ZUG-11 AK1: with the action %s should allow exactly the rights of the table',
  (action, allowed) => {
    const rights = ['none', 'view', 'comment', 'edit', 'full'] as const;

    expect(rights.filter((right) => can(right, action))).toEqual(allowed);
  },
);

/** For each right from none to full, whether it is enough to moderate. */
it.each<[string, Omit<ModerationInput, 'right' | 'isVisit'>, Right[]]>([
  ['a member', { isGuest: false, isNamed: false, mode: 'editors' }, ['edit', 'full']],
  ['a guest', { isGuest: true, isNamed: false, mode: 'editors' }, ['full']],
  ['a named guest', { isGuest: true, isNamed: true, mode: 'editors' }, ['edit', 'full']],
  [
    'a member where only named people may',
    { isGuest: false, isNamed: false, mode: 'named' },
    ['full'],
  ],
  [
    'a named member where only named people may',
    { isGuest: false, isNamed: true, mode: 'named' },
    ['edit', 'full'],
  ],
  [
    'a named guest where only named people may',
    { isGuest: true, isNamed: true, mode: 'named' },
    ['edit', 'full'],
  ],
])('WRK-01 AK1: with %s should let exactly these rights moderate', (_case, input, allowed) => {
  const rights = ['none', 'view', 'comment', 'edit', 'full'] as const;

  expect(rights.filter((right) => mayModerate({ right, isVisit: false, ...input }))).toEqual(
    allowed,
  );
});

it.each(['editors', 'named'] as const)(
  'ZUG-10 AK5: with a reason for a short time and %s moderating should not let the administration',
  (mode) => {
    const visitor = { right: 'edit', isGuest: false, isNamed: true, mode, isVisit: true } as const;

    expect(mayModerate(visitor)).toBe(false);
  },
);

it.each([
  ['view', ['view', 'comment', 'edit', 'full']],
  ['edit', ['edit', 'full']],
] as const)(
  'ZUG-11 AK2: with the export open from "%s" on should offer it to exactly these rights',
  (needed, allowed) => {
    const rights = ['none', 'view', 'comment', 'edit', 'full'] as const;

    expect(rights.filter((right) => mayExport(right, needed))).toEqual(allowed);
  },
);

const someoneElse = { id: alice, isAway: false };

it.each([
  ['nobody moderating', { moderator: null }, true],
  ['somebody else moderating', { moderator: someoneElse }, false],
  ['somebody else away', { moderator: { ...someoneElse, isAway: true } }, true],
  ['the person moderating', { moderator: { id: bob, isAway: false } }, true],
  ['full access', { moderator: someoneElse, right: 'full' as const }, true],
  ['nobody moderating, but no permission to', { moderator: null, mayModerate: false }, false],
  [
    'the person moderating, but no permission any more',
    { moderator: { id: bob, isAway: false }, mayModerate: false },
    false,
  ],
])('WRK-01 AK4: with %s should answer whether the person has control', (_case, input, expected) => {
  expect(mayControl({ person: bob, right: 'edit', mayModerate: true, ...input })).toBe(expected);
});
