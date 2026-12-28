import type { Id } from '@zukumi/model';
import {
  endingIn,
  type PersonRef,
  type WorkshopPatch,
  type WorkshopState,
} from '@zukumi/model/service';
import { awayFrom, type Moderation } from './moderation.ts';
import type { Turns } from './tables.ts';
import type { StoredWorkshop, withoutTimer } from './workshop-store.ts';

type Timer = NonNullable<WorkshopState['timer']>;
type RefsOf = (ids: readonly Id[]) => PersonRef[];

/** Nobody has to remember to take the right to edit back. */
const longestOpeningMs = 24 * 60 * 60 * 1000;

export function moderatorOf(
  moderator: Awaited<ReturnType<Moderation['moderatorOf']>>,
  refsOf: RefsOf,
): WorkshopState['moderator'] {
  if (moderator === null) return null;
  const [person] = refsOf([moderator.id]);
  return person === undefined ? null : { person, isAway: moderator.isAway };
}

export function presentationOf(
  presentation: StoredWorkshop['presentation'],
  refsOf: RefsOf,
): WorkshopState['presentation'] {
  if (presentation === null) return null;
  const [presenter] = refsOf([presentation.presenter]);
  return presenter === undefined ? null : { presenter, frame: presentation.frame };
}

/** From when on the state is another one without any change. */
export function nextChange(
  { round, incognito }: Pick<WorkshopState, 'round' | 'incognito'>,
  { moderator_seen_at: seenAt, open_until: openUntil }: StoredWorkshop,
  now: number,
): number | null {
  const coming = [
    seenAt === null ? 0 : awayFrom(seenAt),
    openUntil?.getTime() ?? 0,
    momentOf(round?.shownAt),
    momentOf(incognito?.endsAt),
  ].filter((moment) => moment > now);
  return coming.length === 0 ? null : Math.min(...coming);
}

function momentOf(time: string | null | undefined): number {
  return Date.parse(time ?? '');
}

export function columnsOfPatch(
  { brief, tools, turns, presentation, isOpenForEditing }: WorkshopPatch,
  presenter: Id,
  now: Date,
): Partial<Record<'brief' | 'tools' | 'turns' | 'presentation', string | null>> & {
  open_until?: Date | null;
} {
  const shown = presentation === null ? null : { frame: presentation?.frame, presenter };
  return {
    ...(brief !== undefined && { brief }),
    ...(tools !== undefined && { tools: jsonOf(tools) }),
    ...(turns !== undefined && { turns: jsonOf(turns) }),
    ...(presentation !== undefined && { presentation: jsonOf(shown) }),
    ...(isOpenForEditing !== undefined && {
      open_until: isOpenForEditing ? new Date(now.getTime() + longestOpeningMs) : null,
    }),
  };
}

/** People who no longer exist are left out, and it stays the turn of the same person. */
export function turnsOf(
  { people, position }: Turns,
  refsOf: (ids: readonly Id[]) => PersonRef[],
): WorkshopState['turns'] {
  const known = refsOf(people);
  const before = refsOf(people.slice(0, position)).length;
  return known.length === 0
    ? null
    : { people: known, position: Math.min(before, known.length - 1) };
}

export function timerFor(durationMs: number, now: Date): Timer {
  return { durationMs, ...endingIn(durationMs, now.getTime()) };
}

export function timerOf(workshop: StoredWorkshop): Timer | null {
  const { timer_duration_ms: durationMs, timer_ends_at: endsAt } = workshop;
  if (durationMs === null) return null;
  return {
    durationMs,
    endsAt: endsAt?.toISOString() ?? null,
    remainingMs: workshop.timer_remaining_ms,
  };
}

export function columnsOf({
  durationMs,
  endsAt,
  remainingMs,
}: Timer): Pick<StoredWorkshop, keyof typeof withoutTimer> {
  return {
    timer_duration_ms: durationMs,
    timer_ends_at: endsAt === null ? null : new Date(endsAt),
    timer_remaining_ms: remainingMs,
  };
}

export function jsonOf(value: object | null): string | null {
  return value === null ? null : JSON.stringify(value);
}
