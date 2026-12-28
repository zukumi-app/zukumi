import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import type { AgendaStep } from '@zukumi/model/service';

type Activity = AgendaStep['activity'];

/** Steps for a copy of the objects. They lead to the frames of the copy. */
export function copiedAgenda(
  steps: readonly AgendaStep[],
  objects: ReadonlyMap<Id, Id>,
): AgendaStep[] {
  return steps.map((step) => ({
    ...step,
    id: randomUUID(),
    frame: objects.get(step.frame ?? '') ?? null,
    activity: copiedActivity(step.activity, objects),
  }));
}

function copiedActivity(activity: Activity, objects: ReadonlyMap<Id, Id>): Activity {
  if (activity.type !== 'hidden' || activity.settings.area.type !== 'frame') return activity;
  const { frame } = activity.settings.area;
  // Without its frame, the step cannot start its round in the original either.
  const area = { type: 'frame', frame: objects.get(frame) ?? frame } as const;
  return { ...activity, settings: { ...activity.settings, area } };
}
