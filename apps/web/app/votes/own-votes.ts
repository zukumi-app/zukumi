import type { Id } from '@zukumi/model';
import type { OwnVotes, VoteRules } from '@zukumi/model/service';

export type Refusal = 'none_left' | 'object_full' | 'none_given';

/** Why a vote cannot be given or taken back, `null` for what is possible. */
export interface Refusals {
  readonly give: Refusal | null;
  readonly take: Refusal | null;
}

export function votesFor({ choices }: OwnVotes, object: Id): number {
  return choices.find((choice) => choice.object === object)?.votes ?? 0;
}

export function refusalsFor(
  own: OwnVotes,
  object: Id,
  { perObject }: Pick<VoteRules, 'perObject'>,
): Refusals {
  const given = votesFor(own, object);
  const spent = own.left === 0 ? 'none_left' : null;
  return {
    give: given >= perObject ? 'object_full' : spent,
    take: given === 0 ? 'none_given' : null,
  };
}

/** Gives one vote or takes one back. Says why if that is not possible. */
export function withVote(
  own: OwnVotes,
  object: Id,
  change: 1 | -1,
  rules: Pick<VoteRules, 'perObject'>,
): OwnVotes | Refusal {
  const refusal = refusalsFor(own, object, rules)[change === 1 ? 'give' : 'take'];
  if (refusal !== null) return refusal;
  const votes = votesFor(own, object) + change;
  const others = own.choices.filter((choice) => choice.object !== object);
  const left = own.left - change;
  return {
    ...own,
    choices: votes === 0 ? others : [...others, { object, votes }],
    left,
    // Whoever takes back the last vote is no longer done, unless they have said so.
    isDone: left === 0 || (own.isDone && own.left > 0),
  };
}
