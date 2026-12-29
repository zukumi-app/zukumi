import { areas } from '../blocks/areas.ts';
import { sailboat } from '../blocks/sailboat.ts';
import { table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

export const retrospectives = {
  retrospective: {
    group: 'retrospectives',
    minutes: { from: 20, to: 30 },
    people: { from: 3, to: 12 },
    frames: [
      {
        name: 'look_back',
        blocks: [
          areas({
            grid: ['good bad ideas'],
            fills: { good: 'mint', bad: 'salmon', ideas: 'sky' },
            notes: [2, 3],
          }),
          table({ columns: ['first', 'who', 'until'], emptyRows: 1, widths: [900, 300, 260] }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'look_back', minutes: 5 },
      { do: 'talk', in: 'look_back', minutes: 8 },
      { do: 'vote', in: 'look_back', minutes: 3 },
      { do: 'talk', in: 'look_back', minutes: 6 },
    ],
  },
  sailboat: {
    group: 'retrospectives',
    minutes: { from: 60, to: 75 },
    people: { from: 3, to: 12 },
    frames: [
      {
        name: 'trip',
        blocks: [sailboat({ wind: 'wind', island: 'island', anchor: 'anchor', rocks: 'rocks' })],
      },
      {
        name: 'agree',
        blocks: [
          table({ columns: ['what', 'who', 'until'], emptyRows: 6, widths: [520, 260, 220] }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'trip', minutes: 10 },
      { do: 'show', in: 'trip', minutes: 15 },
      { do: 'talk', in: 'trip', minutes: 10 },
      { do: 'vote', in: 'trip', minutes: 5 },
      { do: 'talk', in: 'agree', minutes: 20 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
