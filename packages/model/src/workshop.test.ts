import { expect, it } from 'vitest';
import { limits } from './limits.ts';
import { testId } from './test-support/factories.ts';
import type { AgendaStep } from './workshop.ts';
import {
  agendaSchema,
  presenterNoteSchema,
  timerStartSchema,
  workshopPatchSchema,
} from './workshop-control.ts';

function step(changes: Partial<AgendaStep> = {}): AgendaStep {
  return {
    id: testId(1),
    brief: 'Collect ideas',
    frame: null,
    durationMs: 60_000,
    tools: null,
    activity: { type: 'open' },
    ...changes,
  };
}

it.each([
  [9_999, false],
  [10_000, true],
  [3 * 60 * 60 * 1000, true],
  [3 * 60 * 60 * 1000 + 1, false],
])('WRK-03 AK1: with a timer of %d ms should answer %s', (durationMs, expected) => {
  expect(timerStartSchema.safeParse({ durationMs }).success).toBe(expected);
});

it.each([
  [140, true],
  [141, false],
])('WRK-02 AK1: with a brief of %d characters should answer %s', (length, expected) => {
  expect(workshopPatchSchema.safeParse({ brief: 'x'.repeat(length) }).success).toBe(expected);
});

it.each([
  ['a line break in the brief', { brief: 'a\nb' }],
  ['an empty brief', { brief: '  ' }],
  ['an unknown tool', { tools: ['laser'] }],
  ['an empty list of tools', { tools: [] }],
  ['a position behind the last person', { turns: { people: [testId(1)], position: 1 } }],
  ['a person who comes twice', { turns: { people: [testId(1), testId(1)], position: 0 } }],
  ['nobody in the order', { turns: { people: [], position: 0 } }],
  [
    'a presentation neither taken over nor not',
    { presentation: { frame: testId(1), takesOver: false } },
  ],
  [
    'a presenter chosen by the browser',
    { presentation: { frame: testId(1), presenter: testId(2) } },
  ],
  ['an unknown key', { version: 3 }],
  ['nothing to change', {}],
])('with %s should refuse the change of a workshop', (_case, patch) => {
  expect(workshopPatchSchema.safeParse(patch).success).toBe(false);
});

it('with everything taken back should accept the change of a workshop', () => {
  const patch = { brief: null, tools: null, turns: null, presentation: null };

  expect(workshopPatchSchema.parse(patch)).toEqual(patch);
});

it.each<[string, AgendaStep]>([
  ['an open step', step()],
  [
    'a step that shows something',
    step({ brief: '', activity: { type: 'show' }, durationMs: null }),
  ],
  [
    'a hidden round in a frame',
    step({
      frame: testId(2),
      activity: {
        type: 'hidden',
        settings: {
          area: { type: 'frame', frame: testId(2) },
          names: 'withheld',
          others: 'sheets',
          look: null,
        },
      },
    }),
  ],
  [
    'a vote',
    step({
      activity: {
        type: 'vote',
        settings: { question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true },
      },
    }),
  ],
])('WRK-02 AK3: with %s should accept the agenda', (_case, prepared) => {
  expect(agendaSchema.parse({ steps: [prepared] })).toEqual({ steps: [prepared] });
});

it.each([
  ['two steps with the same id', [step(), step()]],
  [
    'too many steps',
    Array.from({ length: limits.agendaSteps + 1 }, (_, index) => step({ id: testId(index) })),
  ],
])('with %s should refuse the agenda', (_case, steps) => {
  expect(agendaSchema.safeParse({ steps }).success).toBe(false);
});

it.each([
  ['several lines', 'First\n\tthen', true],
  ['a null character', 'a\0b', false],
  ['too many characters', 'x'.repeat(4_001), false],
])('WRK-11 AK2: with %s should answer whether it is a note', (_case, text, expected) => {
  expect(presenterNoteSchema.safeParse({ text }).success).toBe(expected);
});
