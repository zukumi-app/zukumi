import type { Id } from '@zukumi/model';
import type { AgendaStep } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { startVote } from '../votes/votes.ts';
import { columnsOf, timerFor } from './workshop-look.ts';
import { changeWorkshop } from './workshop-store.ts';

/** Behind the last step. */
const noStep = {
  id: null,
  brief: '',
  frame: null,
  durationMs: null,
  tools: null,
  activity: { type: 'open' },
} as const satisfies Omit<AgendaStep, 'id'> & { id: null };

export type Step = AgendaStep | typeof noStep;

/** The step with the given id, and the chosen one or the one behind it. */
export function stepsAround(
  steps: readonly AgendaStep[],
  from: Id | null,
  to: Id | null | undefined,
): { done: AgendaStep | undefined; next: Step } {
  if (to === from || steps.length === 0) throw new ProblemException('step_changed');
  const index = steps.findIndex(({ id }) => id === from);
  const done = steps[index];
  if (to === undefined) return { done, next: steps[index + 1] ?? noStep };
  if (to === null) return { done, next: noStep };
  const next = steps.find(({ id }) => id === to);
  if (next === undefined) throw new ProblemException('step_changed');
  return { done, next };
}

/** A round has already begun on its own. */
export async function startActivity(
  transaction: Database,
  board: Id,
  { activity, frame, durationMs }: Step,
  start: { readonly by: Id; readonly at: Date },
): Promise<void> {
  switch (activity.type) {
    case 'vote':
      await startVote(
        transaction,
        board,
        { ...activity.settings, frame, durationMs, endsAt: null },
        start,
      );
      break;
    case 'hidden':
      break;
    case 'open':
    case 'show':
      if (durationMs === null) return;
      await changeWorkshop(transaction, board, columnsOf(timerFor(durationMs, start.at)));
  }
}
