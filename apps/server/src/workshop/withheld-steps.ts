import { isDeepStrictEqual } from 'node:util';
import type { Id } from '@zukumi/model';
import type { AgendaStep } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';
import { hiddenIds } from '../withheld/withheld-store.ts';
import { stepsOf } from './workshop-store.ts';

/** The agenda without anything that says what hidden frames are about. The same list if none is. */
export function withoutHiddenFrames(
  steps: readonly AgendaStep[],
  hidden: ReadonlySet<Id>,
): readonly AgendaStep[] {
  if (!steps.some((step) => isAboutHidden(step, hidden))) return steps;
  return steps.map((step) => (isAboutHidden(step, hidden) ? emptied(step) : step));
}

/** Whoever has just become a moderator may still send back steps they never saw the contents of. */
export function withContentsKept(
  sent: readonly AgendaStep[],
  saved: readonly AgendaStep[],
  hidden: ReadonlySet<Id>,
): AgendaStep[] {
  const withheld = new Map(
    saved.filter((step) => isAboutHidden(step, hidden)).map((step) => [step.id, step]),
  );
  return sent.map((step) => {
    const known = withheld.get(step.id);
    return known !== undefined && isDeepStrictEqual(step, emptied(known)) ? known : step;
  });
}

/** For copies, which take nothing along that is hidden. */
export async function openStepsOf(database: Database, board: Id): Promise<AgendaStep[]> {
  const steps = await stepsOf(database, board);
  const hidden = await hiddenIds(database, board);
  return steps.filter((step) => !isAboutHidden(step, hidden));
}

function isAboutHidden({ frame, activity }: AgendaStep, hidden: ReadonlySet<Id>): boolean {
  if (frame !== null && hidden.has(frame)) return true;
  if (activity.type !== 'hidden' || activity.settings.area.type !== 'frame') return false;
  return hidden.has(activity.settings.area.frame);
}

/** Still counts as a step, so that everybody sees the same progress. */
function emptied({ id }: AgendaStep): AgendaStep {
  return { id, brief: '', frame: null, durationMs: null, tools: null, activity: { type: 'open' } };
}
