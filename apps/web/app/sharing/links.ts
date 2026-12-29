import type { Id } from '@zukumi/model';
import {
  linkRightSchema,
  longestUnusedHours,
  usualLinkDays,
  type BoardSharing,
  type LinkRight,
  type ShareLink,
  type ShareLinkWish,
} from '@zukumi/model/service';

const linkRights = linkRightSchema.options;

const usualRight: LinkRight = 'comment';
const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

/** What somebody decides about a link. */
export interface LinkChoice {
  readonly right: LinkRight;
  /** How long it gives this right. Empty or anything else while somebody is typing. */
  readonly days: number | string;
  /** What is left after that. */
  readonly afterwards: 'none' | 'view';
}

type Limits = BoardSharing['limits'];

export function rightsWithin({ right }: Pick<Limits, 'right'>): readonly LinkRight[] {
  return linkRights.slice(0, linkRights.indexOf(right) + 1);
}

/** Chosen until the person decides otherwise. In a workshop guests should take part. */
export function usualChoice(limits: Limits, isForWorkshop = false): LinkChoice {
  return {
    right: lowered(isForWorkshop ? 'edit' : usualRight, limits),
    days: usualDays(limits),
    afterwards: 'view',
  };
}

function usualDays({ days }: Pick<Limits, 'days'>): number {
  return Math.min(usualLinkDays, days);
}

export function isWithin(value: number | string, longest: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= longest;
}

/** What the server is asked for, or `null` if the days are none it would accept. */
export function wishFor(
  { right, days, afterwards }: LinkChoice,
  longestDays: number,
  now: number,
): ShareLinkWish | null {
  if (!isWithin(days, longestDays)) return null;
  const expiresAt = new Date(now + days * dayMs).toISOString();
  return { right, expiresAt, afterwards: right === 'view' ? 'none' : afterwards };
}

/** A link as somebody can change it. */
export interface LinkDraft extends LinkChoice {
  /** `null` if somebody has used it, so that it no longer lapses. */
  readonly unusedHours: number | string | null;
}

/** Begins with what applies now. A link that only allows viewing by now gets its usual time again. */
export function draftOf(link: ShareLink, limits: Limits, now: number): LinkDraft {
  const { viewOnlyFrom, unusedUntil } = link;
  const rest = Math.ceil((endOfRight(link) - now) / dayMs);
  return {
    right: lowered(link.chosenRight ?? link.right, limits),
    days: rest < 1 ? usualDays(limits) : rest,
    afterwards: viewOnlyFrom === null ? 'none' : 'view',
    unusedHours: unusedUntil === null ? null : hoursUntil(unusedUntil, now),
  };
}

/** A link from before a shorter limit may keep the days it has left. */
export function longestDaysFor(link: ShareLink, { days }: Limits, now: number): number {
  return Math.max(days, Math.ceil((endOfRight(link) - now) / dayMs));
}

/** Keeps every time that nobody has changed, instead of rounding it. */
export function changeOf(
  link: ShareLink,
  { before, after }: { readonly before: LinkDraft; readonly after: LinkDraft },
  { longestDays, now }: { readonly longestDays: number; readonly now: number },
): ShareLinkWish | null {
  const wish = wishFor(after, longestDays, now);
  if (wish === null) return null;
  const end = endOfRight(link);
  const keepsEnd = after.days === before.days && end > now;
  const terms = keepsEnd ? { ...wish, expiresAt: new Date(end).toISOString() } : wish;
  const { unusedHours } = after;
  if (unusedHours === null || unusedHours === before.unusedHours) return terms;
  return isWithin(unusedHours, longestUnusedHours) ? { ...terms, unusedHours } : null;
}

function endOfRight({ viewOnlyFrom, expiresAt }: ShareLink): number {
  return Date.parse(viewOnlyFrom ?? expiresAt);
}

function hoursUntil(time: string, now: number): number {
  return Math.max(1, Math.ceil((Date.parse(time) - now) / hourMs));
}

function lowered(right: LinkRight, limits: Pick<Limits, 'right'>): LinkRight {
  return rightsWithin(limits).includes(right) ? right : limits.right;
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

/** How many people a link is the reason for, by what would remain without it. */
export interface LinkLoss {
  readonly everything: number;
  readonly some: number;
}

/** Whoever has the same right through another link loses nothing. */
export function lossOf(link: Id, { people }: BoardSharing): LinkLoss {
  const through = people.filter((entry) => entry.link === link);
  return {
    everything: through.filter(({ withoutLink }) => withoutLink === 'none').length,
    some: through.filter(
      ({ right, withoutLink }) => withoutLink !== 'none' && withoutLink !== right,
    ).length,
  };
}
