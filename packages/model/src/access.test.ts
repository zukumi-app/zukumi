import { expect, it } from 'vitest';
import type { AccessInput, PersonRole, Right, TeamRole } from './rights.ts';
import { accessOf } from './access.ts';
import { alice, bob } from './test-support/factories.ts';

const entries = [null, 'none', 'view', 'comment', 'edit', 'full'] as const;
const links = [null, 'view', 'comment', 'edit'] as const;
const teamRoles = [null, 'owner', 'admin', 'member', 'guest'] as const;

const own = { type: 'personal', owner: bob } as const;
const foreign = { type: 'personal', owner: alice } as const;
const team = (role: TeamRole | null, memberDefault: Right = 'edit'): AccessInput['place'] => ({
  type: 'team',
  role,
  memberDefault,
});

function access(
  role: PersonRole,
  place: AccessInput['place'],
  input: Partial<AccessInput> = {},
): ReturnType<typeof accessOf> {
  return accessOf({
    account: { id: bob, role },
    place,
    entry: null,
    projectEntry: null,
    link: null,
    isWorkshopOpen: false,
    hasReason: false,
    ...input,
  });
}

/** Rights with no link and with links to view, comment and edit. */
type ByLink = readonly [Right, Right, Right, Right];
const always = (right: Right): ByLink => [right, right, right, right];

/** What an entry gives to people without a role that counts. In the order of the entries. */
const entryAndLink: readonly ByLink[] = [
  ['none', 'view', 'comment', 'edit'],
  always('none'),
  ['view', 'view', 'comment', 'edit'],
  ['comment', 'comment', 'comment', 'edit'],
  always('edit'),
  always('full'),
];
const forGuests = [...entryAndLink.slice(0, -1), always('edit')];
const forMembers = [always('edit'), ...entryAndLink.slice(1)];
const fullWithEveryEntry = entries.map(() => always('full'));
/** Without an entry or with a ban, the administration has to give a reason first. */
const forAdministration = entries.map((entry) =>
  always((entry ?? 'none') === 'none' ? 'none' : 'full'),
);

/** The table of the requirement. Each row has six entries with four links. */
const table: readonly (readonly [string, PersonRole, AccessInput['place'], readonly ByLink[]])[] = [
  ['the owner of a personal board', 'member', own, fullWithEveryEntry],
  ['an owner of the organization, board of somebody else', 'owner', foreign, entryAndLink],
  ['an administrator, board of somebody else', 'admin', foreign, entryAndLink],
  ['a member, board of somebody else', 'member', foreign, entryAndLink],
  ['a guest of the organization, board of somebody else', 'guest', foreign, forGuests],
  ['an owner of the team', 'member', team('owner'), fullWithEveryEntry],
  ['an administrator of the team', 'member', team('admin'), fullWithEveryEntry],
  ['an owner of the organization, board of a team', 'owner', team(null), forAdministration],
  ['an administrator, board of a team', 'admin', team(null), forAdministration],
  ['an owner of the organization in the team', 'owner', team('member'), fullWithEveryEntry],
  ['an administrator in the team', 'admin', team('member'), fullWithEveryEntry],
  ['an administrator as a guest in the team', 'admin', team('guest'), fullWithEveryEntry],
  ['a guest of the organization in the team', 'guest', team('guest'), forGuests],
  ['a member of the team', 'member', team('member'), forMembers],
  ['a guest in the team', 'member', team('guest'), forGuests],
  ['a member of the organization without the team', 'member', team(null), entryAndLink],
  ['a guest of the organization without the team', 'guest', team(null), forGuests],
];

const everyCombination = table.flatMap(([person, role, place, rows]) =>
  entries.flatMap((entry, row) =>
    links.map((link, column) => {
      const expected = rows[row]?.[column] ?? 'missing';
      return [person, entry, link, expected, role, place] as const;
    }),
  ),
);

it.each(everyCombination)(
  'ZUG-10 AK1, ZUG-09 AK1: with %s, the entry %s and a link to %s should give %s',
  (...[, entry, link, expected, role, place]) => {
    expect(access(role, place, { entry, link }).right).toBe(expected);
  },
);

it.each(links.map((link) => [link, link ?? 'none'] as const))(
  'ZUG-10 AK1: with a guest without an account and a link to %s should give %s',
  (link, expected) => {
    expect(access('link_guest', team(null), { link }).right).toBe(expected);
  },
);

const pairs = entries.flatMap((entry) =>
  entries.map((projectEntry) => {
    const expected = entry ?? projectEntry ?? 'edit';
    return [entry, projectEntry, expected] as const;
  }),
);

it.each(pairs)(
  'ZUG-10 AK1: with the entry %s at the board and %s at the project should give a member %s',
  (entry, projectEntry, expected) => {
    expect(access('member', team('member'), { entry, projectEntry }).right).toBe(expected);
  },
);

it.each(['none', 'view', 'comment', 'edit', 'full'] as const)(
  'ZUG-10 AK1: with %s for every member should give it to members and nothing to guests',
  (memberDefault) => {
    const rights = [
      access('member', team('member', memberDefault)).right,
      access('member', team('guest', memberDefault)).right,
      access('member', team(null, memberDefault)).right,
    ];

    expect(rights).toEqual([memberDefault, 'none', 'none']);
  },
);

it('ZUG-10 AK1: with nothing for members should still let a link raise the right', () => {
  const { right, source } = access('member', team('member', 'none'), { link: 'comment' });

  expect([right, source]).toEqual(['comment', 'link']);
});

it.each(['entry', 'projectEntry'] as const)(
  'ZUG-10 AK1: with a ban as %s should hold against links, the team and an open workshop',
  (place) => {
    const banned = access('member', team('member', 'full'), {
      [place]: 'none',
      link: 'edit',
      isWorkshopOpen: true,
    });

    expect(banned.right).toBe('none');
  },
);

it('ZUG-10 AK1: with a ban at the project should let an entry at the board decide', () => {
  const input = { entry: 'view', projectEntry: 'none', link: 'comment' } as const;

  expect(access('member', team('member'), input).right).toBe('comment');
});

it.each(['owner', 'admin'] as const)(
  'ZUG-10 AK1: with a guest of the organization as %s of a team should give no more than editing',
  (role) => {
    expect(access('guest', team(role)).right).toBe('edit');
  },
);

it('WRK-01: with an open workshop should raise commenting to editing, but not viewing', () => {
  const rights = (['view', 'comment'] as const).map(
    (entry) => access('member', team(null), { entry, isWorkshopOpen: true }).right,
  );

  expect(rights).toEqual(['view', 'edit']);
});

// A reason for the administration

const administrators = ['owner', 'admin'] as const;

it.each(administrators.flatMap((role) => teamRoles.map((teamRole) => [role, teamRole] as const)))(
  'ZUG-10 AK5: with the organization role %s and the team role %s should ask outsiders for a reason',
  (role, teamRole) => {
    expect(access(role, team(teamRole)).needsReason).toBe(teamRole === null);
  },
);

it.each([
  ['a reason', { hasReason: true }, false],
  ['an entry at the board', { entry: 'view' }, false],
  ['an entry at the project', { projectEntry: 'view' }, false],
  ['a ban', { entry: 'none' }, true],
  ['a link', { link: 'edit' }, true],
] as const)(
  'ZUG-10 AK5: with %s should know whether a reason is needed',
  (_case, input, expected) => {
    expect(access('admin', team(null), input).needsReason).toBe(expected);
  },
);

it.each(administrators.flatMap((role) => entries.map((entry) => [role, entry] as const)))(
  'ZUG-10 AK5: with a reason, the role %s and the entry %s should give full access only with an entry',
  (role, entry) => {
    const { right } = access(role, team(null), { entry, link: 'edit', hasReason: true });

    expect(right).toBe((entry ?? 'none') === 'none' ? 'edit' : 'full');
  },
);

it('ZUG-09 AK1: with a personal board should never offer the administration a reason', () => {
  expect(access('owner', foreign)).toEqual({ right: 'none', source: 'none', needsReason: false });
});

// Where the right comes from

it.each([
  ['the owner', own, {}, 'owner'],
  ['a role in the team', team('admin'), { entry: 'view' }, 'team_role'],
  ['an entry at the board', team('member'), { entry: 'view', projectEntry: 'full' }, 'board_entry'],
  ['an entry at the project', team('member'), { projectEntry: 'view' }, 'project_entry'],
  ['the team', team('member'), {}, 'team_default'],
  ['a link that raises', team('member', 'view'), { link: 'edit' }, 'link'],
  ['a link that does not raise', team('member', 'edit'), { link: 'edit' }, 'team_default'],
  ['nothing', team(null), {}, 'none'],
] as const)('ZUG-12 AK2: with %s should say so', (_case, place, input, expected) => {
  expect(access('member', place, input).source).toBe(expected);
});
