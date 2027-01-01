import { randomUUID } from 'node:crypto';
import type { AgendaStep } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { withContentsKept, withoutHiddenFrames } from './withheld-steps.ts';

const frame = randomUUID();
const hidden = new Set([frame]);

const vote = {
  type: 'vote',
  settings: { question: 'Merge the teams?', perPerson: 3, perObject: 1, guestsMayVote: false },
} as const;
const round = {
  type: 'hidden',
  settings: { area: { type: 'frame', frame }, names: 'shown', others: 'sheets', look: null },
} as const;

function step(changes: Partial<AgendaStep> = {}): AgendaStep {
  return {
    id: randomUUID(),
    brief: 'The merger',
    frame: null,
    durationMs: 60_000,
    tools: ['hand'],
    activity: { type: 'open' },
    ...changes,
  };
}

const empty = {
  brief: '',
  frame: null,
  durationMs: null,
  tools: null,
  activity: { type: 'open' },
} as const;

it.each([
  ['its place', step({ frame, activity: vote })],
  ['only the area of its round', step({ activity: round })],
])(
  'WRK-13 AK2: with a hidden frame as %s should keep back what the step is about',
  (...[, about]) => {
    const other = step({ frame: randomUUID() });

    const open = withoutHiddenFrames([about, other], hidden);

    expect(open).toEqual([{ ...empty, id: about.id }, other]);
  },
);

it('with nothing hidden in the agenda should leave it as it is', () => {
  const steps = [step(), step({ frame: randomUUID() })];

  expect(withoutHiddenFrames(steps, hidden)).toBe(steps);
});

it('with emptied steps sent back should keep the contents nobody has seen', () => {
  const saved = [step({ frame, activity: vote }), step()];
  const sent = withoutHiddenFrames(saved, hidden).toReversed();

  expect(withContentsKept(sent, saved, hidden)).toEqual(saved.toReversed());
});

it('with a hidden step changed by a moderator should save the change', () => {
  const saved = step({ frame });
  const changed = { ...saved, brief: 'Later' };

  expect(withContentsKept([changed], [saved], hidden)).toEqual([changed]);
});

it('with an open step emptied should save it empty', () => {
  const saved = step();
  const cleared = { ...empty, id: saved.id };

  expect(withContentsKept([cleared], [saved], hidden)).toEqual([cleared]);
});
