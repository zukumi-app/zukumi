import type { Id } from '@zukumi/model';
import {
  phaseOf,
  restOf,
  type AgendaStep,
  type RoundSettings,
  type WorkshopState,
} from '@zukumi/model/service';
import { hidingFor } from '../rounds/start-choice';
import type { StepChange } from './routes';

/** Steps that nobody else has seen yet. */
export interface AgendaDraft {
  readonly steps: readonly AgendaStep[];
  /** What was saved when the person began. */
  readonly basis: readonly AgendaStep[];
}

type Activity = AgendaStep['activity']['type'];

/** The kinds of steps to choose from. */
export const activities = ['open', 'hidden', 'vote', 'show'] as const satisfies readonly Activity[];

const usualVote = { perPerson: 3, perObject: 1, guestsMayVote: false } as const;

export function newStep(id: Id): AgendaStep {
  return { id, brief: '', frame: null, durationMs: null, tools: null, activity: { type: 'open' } };
}

const areaOf = (frame: Id | null) =>
  frame === null ? ({ type: 'board' } as const) : ({ type: 'frame', frame } as const);

/**
 * Another kind of step. The question of a vote starts with the brief. Only open steps limit the
 * tools, because nobody could see or change the limit elsewhere.
 */
export function withActivity(step: AgendaStep, type: Activity): AgendaStep {
  if (step.activity.type === type) return step;
  switch (type) {
    case 'open':
      return { ...step, activity: { type } };
    case 'show':
      return { ...step, tools: null, activity: { type } };
    case 'vote': {
      const settings = { ...usualVote, question: step.brief };
      return { ...step, tools: null, activity: { type, settings } };
    }
    case 'hidden': {
      const settings = { area: areaOf(step.frame), ...hidingFor('shown') };
      return { ...step, tools: null, activity: { type, settings } };
    }
  }
}

/** Another place. What is hidden is hidden there as well. */
export function withPlace(step: AgendaStep, frame: Id | null): AgendaStep {
  const { activity } = step;
  if (activity.type !== 'hidden') return { ...step, frame };
  const settings = { ...activity.settings, area: areaOf(frame) };
  return { ...step, frame, activity: { ...activity, settings } };
}

/** The frame a step begins with. Slides always need one, so the first stands in for it. */
export function placeOf(step: AgendaStep, frames: readonly { readonly id: Id }[]): Id | null {
  if (step.activity.type !== 'show' || frames.some(({ id }) => id === step.frame)) {
    return step.frame;
  }
  return frames[0]?.id ?? null;
}

/** What becomes of the names in a hidden step. */
export function withNames(step: AgendaStep, names: RoundSettings['names']): AgendaStep {
  const { activity } = step;
  if (activity.type !== 'hidden') return step;
  const settings = { ...activity.settings, ...hidingFor(names) };
  return { ...step, activity: { ...activity, settings } };
}

export function withStep(steps: readonly AgendaStep[], changed: AgendaStep): AgendaStep[] {
  return steps.map((step) => (step.id === changed.id ? changed : step));
}

/** One place up or down. The same list at its ends. */
export function moved(
  steps: readonly AgendaStep[],
  id: Id,
  direction: 1 | -1,
): readonly AgendaStep[] {
  const from = steps.findIndex((step) => step.id === id);
  const step = steps[from];
  const to = from + direction;
  if (step === undefined || to < 0 || to >= steps.length) return steps;
  return steps.filter((other) => other !== step).toSpliced(to, 0, step);
}

/** A vote needs a question, everything else may stay empty. */
export function isComplete({ activity }: AgendaStep): boolean {
  return activity.type !== 'vote' || activity.settings.question.trim() !== '';
}

export type NextStep =
  | { readonly type: 'step'; readonly step: AgendaStep; readonly number: number }
  /** The last step is running. */
  | { readonly type: 'end' };

/** What "next" leads to, `null` without an agenda. */
export function nextStepOf({ current, steps }: WorkshopState['agenda']): NextStep | null {
  if (steps.length === 0) return null;
  const index = steps.findIndex(({ id }) => id === current) + 1;
  const step = steps[index];
  return step === undefined ? { type: 'end' } : { type: 'step', step, number: index + 1 };
}

/** What the end of the agenda would end as well, or leave behind although it looks like it. */
export type EndingConcern = 'timer' | 'vote' | 'hidden';

/** What somebody should know before the agenda ends. Nothing if only the agenda is running. */
export function concernsOfEnding(
  { round, vote, timer }: WorkshopState,
  now: number,
): EndingConcern[] {
  const isRunning: Readonly<Record<EndingConcern, boolean>> = {
    timer: timer !== null && restOf(timer, now) !== 0,
    vote: vote?.result === null,
    hidden: round !== null && phaseOf(round, now) !== 'over',
  };
  return (['timer', 'vote', 'hidden'] as const).filter((concern) => isRunning[concern]);
}

/** Names the end, because somebody may have added a step behind the last one meanwhile. */
export function endingOf(from: Id): StepChange {
  return { from, to: null };
}

/** Whether somebody else presents on their own, and not for the step that is about to end. */
export function endsForeignSlides(
  { presentation, agenda }: Pick<WorkshopState, 'presentation' | 'agenda'>,
  own: Id | null,
): boolean {
  const step = agenda.steps.find(({ id }) => id === agenda.current);
  return (
    presentation !== null && presentation.presenter.id !== own && step?.activity.type !== 'show'
  );
}
