import type { Id } from '@zukumi/model';
import type { OwnVotes, VoteRules } from '@zukumi/model/service';

export type Refusal = 'none_left' | 'object_full' | 'none_given';

export function votesFor({ choices }: OwnVotes, object: Id): number {
  return choices.find((choice) => choice.object === object)?.votes ?? 0;
}

/** Gives one vote or takes one back. Says why if that is not possible. */
export function withVote(
  own: OwnVotes,
  object: Id,
  change: 1 | -1,
  { perObject }: Pick<VoteRules, 'perObject'>,
): OwnVotes | Refusal {
  const before = votesFor(own, object);
  if (change === -1 && before === 0) return 'none_given';
  if (change === 1 && before >= perObject) return 'object_full';
  if (change === 1 && own.left === 0) return 'none_left';
  const votes = before + change;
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
