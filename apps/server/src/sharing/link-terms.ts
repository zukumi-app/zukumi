import type { BoardSharing, LinkRight, ShareLinkCreate } from '@zukumi/model/service';
import { ProblemException } from '../http/problem.ts';

/** Browsers choose the end by their own clock, which may be ahead. */
const clockToleranceMs = 5 * 60 * 1000;
const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;

/** What a link gives and until when. */
export interface LinkTerms {
  readonly right: LinkRight;
  /** The end of all access. */
  readonly expiresAt: Date;
  /** From then on the link only allows viewing. */
  readonly viewOnlyFrom: Date | null;
}

type Wish = Pick<ShareLinkCreate, 'right' | 'expiresAt' | 'afterwards'>;

/**
 * Viewing goes on for as long as the organization lets a link be valid, because every link has an end.
 * A link that has been longer already may keep its end, since a shorter limit applies to new ones.
 */
export function termsFor(
  { right, expiresAt, afterwards }: Wish,
  { days }: Pick<BoardSharing['limits'], 'days'>,
  now: Date,
  before: LinkTerms | null = null,
): LinkTerms {
  const end = new Date(expiresAt);
  const latest = Math.max(
    now.getTime() + days * dayMs + clockToleranceMs,
    before === null ? 0 : endOfRight(before).getTime(),
  );
  if (end <= now || end.getTime() > latest) throw new ProblemException('invalid_request');
  // Viewing less than viewing is not possible.
  return afterwards === 'none' || right === 'view'
    ? { right, expiresAt: end, viewOnlyFrom: null }
    : { right, expiresAt: new Date(end.getTime() + days * dayMs), viewOnlyFrom: end };
}

/** The same terms for a new link, as far as the organization allows them now. */
export function withinLimits(
  { right, expiresAt, viewOnlyFrom }: LinkTerms,
  { days }: Pick<BoardSharing['limits'], 'days'>,
  now: Date,
): LinkTerms {
  const latestAfter = (start: Date): Date => new Date(start.getTime() + days * dayMs);
  if (viewOnlyFrom === null) {
    return { right, expiresAt: earlier(expiresAt, latestAfter(now)), viewOnlyFrom };
  }
  const lowered = earlier(viewOnlyFrom, latestAfter(now));
  // Viewing may have begun already.
  const viewingFrom = lowered > now ? lowered : now;
  return {
    right,
    expiresAt: earlier(expiresAt, latestAfter(viewingFrom)),
    viewOnlyFrom: lowered,
  };
}

function earlier(one: Date, other: Date): Date {
  return one < other ? one : other;
}

export function unusedUntil(hours: number, now: Date): Date {
  return new Date(now.getTime() + hours * hourMs);
}

function endOfRight({ expiresAt, viewOnlyFrom }: LinkTerms): Date {
  return viewOnlyFrom ?? expiresAt;
}
