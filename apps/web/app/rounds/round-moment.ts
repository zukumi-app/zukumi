import { countdownMs, phaseOf, type Phase, type RoundInfo } from '@zukumi/model/service';

/** How a round stands at one moment. */
export interface RoundMoment {
  readonly round: RoundInfo;
  readonly phase: Phase;
  /** Seconds until the start or the reveal, while everybody counts down together. */
  readonly count: number | null;
}

/** `null` without a round, and once everybody sees its notes. */
export function roundMoment(round: RoundInfo | null, now: number): RoundMoment | null {
  if (round === null) return null;
  const phase = phaseOf(round, now);
  if (phase === 'over') return null;
  const end = countdownEnd(round, phase);
  return { round, phase, count: end === null ? null : Math.max(1, Math.ceil((end - now) / 1_000)) };
}

/** Milliseconds until the moment looks different, `null` if only the server can change it. */
export function untilNextMoment({ round, phase }: RoundMoment, now: number): number | null {
  const end = countdownEnd(round, phase);
  if (end !== null) {
    const rest = (end - now) % 1_000;
    return rest === 0 ? 1_000 : rest;
  }
  const next = phase === 'revealing' ? round.shownAt : round.endsAt;
  return next === null ? null : Math.max(1, Date.parse(next) - now);
}

function countdownEnd({ startsAt, endsAt }: RoundInfo, phase: Phase): number | null {
  if (phase === 'announced') return Date.parse(startsAt);
  return phase === 'countdown' && endsAt !== null ? Date.parse(endsAt) + countdownMs : null;
}
