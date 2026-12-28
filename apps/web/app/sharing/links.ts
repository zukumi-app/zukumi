import type { Id } from '@zukumi/model';
import {
  linkRightSchema,
  type BoardSharing,
  type LinkRight,
  type ShareLink,
} from '@zukumi/model/service';

const linkRights = linkRightSchema.options;

const usualRight: LinkRight = 'comment';
const usualDays = 7;
const commonDays = [1, usualDays, 30];

export interface LinkChoices {
  readonly rights: readonly LinkRight[];
  readonly days: readonly number[];
  /** Chosen until the person decides otherwise. */
  readonly usual: { readonly right: LinkRight; readonly days: number };
}

/** What a new link can be, up to what the organisation allows. In a workshop guests should take part. */
export function choicesWithin(
  { right, days }: BoardSharing['limits'],
  isForWorkshop = false,
): LinkChoices {
  const rights = linkRights.slice(0, linkRights.indexOf(right) + 1);
  const suggested = isForWorkshop ? 'edit' : usualRight;
  return {
    rights,
    days: [...commonDays.filter((common) => common < days), days],
    usual: {
      right: rights.includes(suggested) ? suggested : right,
      days: Math.min(usualDays, days),
    },
  };
}

export function expiryAfter(days: number, now: number): string {
  return new Date(now + days * 24 * 60 * 60 * 1000).toISOString();
}

/** The secret stands behind the hash, which browsers never send to a server. */
export function linkAddress(origin: string, token: string): string {
  return `${origin}/join#${token}`;
}

/** Links that still let people in or keep somebody on the board, the latest expiry first. */
export function linksInUse({ links }: BoardSharing): ShareLink[] {
  return links
    .filter(({ state }) => state === 'active' || state === 'replaced')
    .toSorted((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
}

/** The most that anyone can do who gets hold of a link. */
export function openRight({ links }: BoardSharing): LinkRight | null {
  return (
    linkRights.findLast((right) =>
      links.some((link) => link.state === 'active' && link.right === right),
    ) ?? null
  );
}

export function peopleOf(link: Id, { people }: BoardSharing): number {
  return people.filter((entry) => entry.link === link).length;
}
