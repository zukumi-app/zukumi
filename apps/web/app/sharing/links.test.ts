import { expect, it } from 'vitest';
import type { BoardSharing, ShareLink } from '@zukumi/model/service';
import { choicesWithin, expiryAfter, linkAddress, linksInUse, openRight, peopleOf } from './links';

const creator = { id: '1', name: 'Mira', color: 'ocean', label: null } as const;

function link(id: string, more: Partial<ShareLink> = {}): ShareLink {
  return {
    id,
    right: 'comment',
    expiresAt: '2026-12-30T12:00:00.000Z',
    createdBy: creator,
    usedBy: 0,
    state: 'active',
    ...more,
  };
}

function sharing(links: ShareLink[], people: BoardSharing['people'] = []): BoardSharing {
  return { links, people, limits: { right: 'edit', days: 90 } };
}

it('ZUG-04: with the usual limits should offer everything and suggest comments for a week', () => {
  expect(choicesWithin({ right: 'edit', days: 90 })).toEqual({
    rights: ['view', 'comment', 'edit'],
    days: [1, 7, 30, 90],
    usual: { right: 'comment', days: 7 },
  });
});

it('ZUG-04: with tighter limits should offer nothing beyond them', () => {
  expect(choicesWithin({ right: 'view', days: 3 })).toEqual({
    rights: ['view'],
    days: [1, 3],
    usual: { right: 'view', days: 3 },
  });
});

it.each([
  ['edit', 'edit'],
  ['comment', 'comment'],
] as const)(
  'ZUG-04: with a workshop and links up to "%s" should suggest "%s"',
  (right, suggested) => {
    expect(choicesWithin({ right, days: 90 }, true).usual.right).toBe(suggested);
  },
);

it('ZUG-04: with a limit that is a usual time should offer it once', () => {
  expect(choicesWithin({ right: 'comment', days: 30 }).days).toEqual([1, 7, 30]);
});

it('ZUG-04: with seven days chosen should end a week from now', () => {
  expect(expiryAfter(7, Date.parse('2026-12-23T10:30:00.000Z'))).toBe('2026-12-30T10:30:00.000Z');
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

it('with people from two links should count only those of the given one', () => {
  const people = ['a', 'a', 'b'].map((id) => ({
    person: creator,
    right: 'edit' as const,
    link: id,
  }));

  expect(peopleOf('a', sharing([], people))).toBe(2);
});
