import { expect, it } from 'vitest';
import type { Right } from '@zukumi/model';
import type { BoardSharing, ShareLink } from '@zukumi/model/service';
import {
  changeOf,
  draftOf,
  linkAddress,
  linksInUse,
  longestDaysFor,
  lossOf,
  openRight,
  rightsWithin,
  usualChoice,
  wishFor,
  type LinkDraft,
} from './links';

const creator = { id: '1', name: 'Mira', color: 'ocean', label: null } as const;

function link(id: string, more: Partial<ShareLink> = {}): ShareLink {
  return {
    id,
    right: 'comment',
    expiresAt: '2026-12-30T12:00:00.000Z',
    viewOnlyFrom: null,
    unusedUntil: null,
    createdBy: creator,
    usedBy: 0,
    state: 'active',
    ...more,
  };
}

function sharing(links: ShareLink[], people: BoardSharing['people'] = []): BoardSharing {
  return { links, people, limits: { right: 'edit', days: 90 } };
}

const now = Date.parse('2026-12-23T10:30:00.000Z');
const limits = { right: 'edit', days: 90 } as const;

it('ZUG-04: with the usual limits should suggest comments for 90 days and viewing afterwards', () => {
  expect(rightsWithin(limits)).toEqual(['view', 'comment', 'edit']);
  expect(usualChoice(limits)).toEqual({ right: 'comment', days: 90, afterwards: 'view' });
});

it('ZUG-04: with links allowed for a year should still suggest 90 days', () => {
  expect(usualChoice({ right: 'edit', days: 365 }).days).toBe(90);
});

it('ZUG-04: with tighter limits should offer nothing beyond them', () => {
  const tight = { right: 'view', days: 3 } as const;

  expect(rightsWithin(tight)).toEqual(['view']);
  expect(usualChoice(tight)).toMatchObject({ right: 'view', days: 3 });
});

it.each([
  ['edit', 'edit'],
  ['comment', 'comment'],
] as const)(
  'ZUG-04: with a workshop and links up to "%s" should suggest "%s"',
  (right, suggested) => {
    expect(usualChoice({ right, days: 90 }, true).right).toBe(suggested);
  },
);

it('ZUG-04: with twelve days chosen should end twelve days from now', () => {
  const wish = wishFor({ right: 'edit', days: 12, afterwards: 'view' }, 90, now);

  expect(wish).toEqual({
    right: 'edit',
    expiresAt: '2027-01-04T10:30:00.000Z',
    afterwards: 'view',
  });
});

it('ZUG-04: with a link for viewing should ask for nothing afterwards', () => {
  const wish = wishFor({ right: 'view', days: 12, afterwards: 'view' }, 90, now);

  expect(wish?.afterwards).toBe('none');
});

it.each([0, -1, 1.5, 91, '', '7'])(
  'ZUG-04: with "%s" typed as the number of days should ask for no link',
  (days) => {
    expect(wishFor({ right: 'edit', days, afterwards: 'none' }, 90, now)).toBeNull();
  },
);

/** Gives 6.5 more days to edit and then lets people view. Nobody has used it yet. */
const waiting = link('a', {
  right: 'edit',
  viewOnlyFrom: '2026-12-29T22:30:00.000Z',
  expiresAt: '2027-03-29T22:30:00.000Z',
  unusedUntil: '2026-12-25T10:00:00.000Z',
});

function changeWith(change: Partial<LinkDraft>, of = waiting): ReturnType<typeof changeOf> {
  const before = draftOf(of, limits, now);
  const after = { ...before, ...change };
  return changeOf(of, { before, after }, { longestDays: longestDaysFor(of, limits, now), now });
}

it('ZUG-04: with a link opened to change should show what applies now', () => {
  expect(draftOf(waiting, limits, now)).toEqual({
    right: 'edit',
    days: 7,
    afterwards: 'view',
    unusedHours: 48,
  });
});

it('ZUG-04: with a link that has fallen back to viewing should show the right it had', () => {
  const lowered = { right: 'view', chosenRight: 'edit' } as const;
  const fallen = link('a', { ...lowered, viewOnlyFrom: '2026-12-20T10:00:00.000Z' });

  expect(draftOf(fallen, { ...limits, days: 365 }, now)).toMatchObject({ right: 'edit', days: 90 });
});

it('ZUG-04: with only the right changed should keep the exact end and the time to wait', () => {
  expect(changeWith({ right: 'comment' })).toEqual({
    right: 'comment',
    expiresAt: '2026-12-29T22:30:00.000Z',
    afterwards: 'view',
  });
});

it('ZUG-04: with other days and hours should count both from now', () => {
  expect(changeWith({ days: 10, unusedHours: 100 })).toEqual({
    right: 'edit',
    expiresAt: '2027-01-02T10:30:00.000Z',
    afterwards: 'view',
    unusedHours: 100,
  });
});

it('ZUG-04: with hours that are not possible should change nothing', () => {
  expect(changeWith({ unusedHours: 0 })).toBeNull();
});

it('ZUG-04: with a link from before a shorter limit should let it keep its days', () => {
  const long = link('a', { expiresAt: '2027-02-21T10:30:00.000Z' });

  expect(longestDaysFor(long, { right: 'edit', days: 14 }, now)).toBe(60);
});

it('ZUG-04 AK4: with a secret should put it where no server and no referrer sees it', () => {
  const address = new URL(linkAddress('https://zukumi.test', 'secret'));

  expect(address.hash).toBe('#secret');
  expect(address.pathname + address.search).toBe('/join');
});

it('with links that ended should list only those that still matter', () => {
  const links = [
    link('expired', { state: 'expired' }),
    link('active'),
    link('revoked', { state: 'revoked' }),
    link('replaced', { state: 'replaced', expiresAt: '2027-01-05T12:00:00.000Z' }),
  ];

  expect(linksInUse(sharing(links)).map(({ id }) => id)).toEqual(['replaced', 'active']);
});

it('ZUG-12 AK1: with several links should name the highest right among the open ones', () => {
  const links = [
    link('a', { right: 'view' }),
    link('b', { right: 'comment' }),
    link('c', { right: 'edit', state: 'replaced' }),
  ];

  expect(openRight(sharing(links))).toBe('comment');
});

it('with no open link should name no right', () => {
  expect(openRight(sharing([link('a', { state: 'revoked' })]))).toBeNull();
});

it('ZUG-04 AK3: with a link to revoke should tell who loses everything from who loses something', () => {
  const through = (id: string, withoutLink: Right) =>
    ({ person: creator, right: 'edit', link: id, withoutLink }) as const;
  const people = [
    ...[through('a', 'none'), through('a', 'none'), through('b', 'none')],
    ...[through('a', 'view'), through('a', 'edit')],
  ];

  expect(lossOf('a', sharing([], people))).toEqual({ everything: 2, some: 1 });
});
