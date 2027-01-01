import {
  countdownMs,
  longestRoundMs,
  phaseOf,
  type Phase,
  type RoundInfo,
} from '@zukumi/model/service';

/** By then the server has tried several times, so waiting alone no longer helps. */
const usualRevealMs = 60_000;

/** How a round stands at one moment. */
export interface RoundMoment {
  readonly round: RoundInfo;
  readonly phase: Phase;
  /** Seconds until the start or the reveal, while everybody counts down together. */
  readonly count: number | null;
  /** Whether the notes should have been revealed long ago. */
  readonly isOverdue: boolean;
}

/** `null` without a round, and once everybody sees its notes. */
export function roundMoment(round: RoundInfo | null, now: number): RoundMoment | null {
  if (round === null) return null;
  const phase = phaseOf(round, now);
  if (phase === 'over') return null;
  const end = countdownEnd(round, phase);
  return {
    round,
    phase,
    count: end === null ? null : Math.max(1, Math.ceil((end - now) / 1_000)),
    isOverdue: phase === 'revealing' && round.shownAt === null && now >= overdueAt(round),
  };
}

/** Milliseconds until the moment looks different, `null` if only the server can change it. */
export function untilNextMoment(
  { round, phase, isOverdue }: RoundMoment,
  now: number,
): number | null {
  const end = countdownEnd(round, phase);
  if (end !== null) {
    const rest = (end - now) % 1_000;
    return rest === 0 ? 1_000 : rest;
  }
  if (phase === 'revealing' && round.shownAt === null) {
    return isOverdue ? null : overdueAt(round) - now;
  }
  const next = phase === 'revealing' ? round.shownAt : round.endsAt;
  return next === null ? null : Math.max(1, Date.parse(next) - now);
}

function overdueAt({ startsAt, endsAt }: RoundInfo): number {
  const end = endsAt === null ? Date.parse(startsAt) + longestRoundMs : Date.parse(endsAt);
  return end + countdownMs + usualRevealMs;
}

function countdownEnd({ startsAt, endsAt }: RoundInfo, phase: Phase): number | null {
  if (phase === 'announced') return Date.parse(startsAt);
  return phase === 'countdown' && endsAt !== null ? Date.parse(endsAt) + countdownMs : null;
}
