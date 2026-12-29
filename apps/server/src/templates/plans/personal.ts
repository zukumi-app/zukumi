import { areas, space } from '../blocks/areas.ts';
import { beside } from '../blocks/block.ts';
import type { TemplatePlan } from '../plan.ts';

export const personal = {
  urgent_important: {
    group: 'personal',
    minutes: { from: 10, to: 20 },
    people: { from: 1, to: 5 },
    frames: [
      {
        name: 'sort',
        blocks: [
          beside(
            space(2, 4, 'straw'),
            areas({
              grid: ['do plan', 'delegate drop'],
              fills: { do: 'salmon', plan: 'sky', delegate: 'lilac', drop: 'mist' },
              notes: [3, 2],
            }),
          ),
        ],
      },
    ],
    steps: [],
  },
  week: {
    group: 'personal',
    minutes: { from: 10, to: 20 },
    people: { from: 1, to: 1 },
    frames: [
      {
        name: 'plan',
        blocks: [
          areas({
            grid: [
              'focus focus focus focus focus focus open',
              'monday tuesday wednesday thursday friday weekend open',
              'monday tuesday wednesday thursday friday weekend done',
              'monday tuesday wednesday thursday friday weekend done',
            ],
            fills: {
              ...{ focus: 'salmon', open: 'mist', done: 'mint', weekend: 'sand' },
              ...{ monday: 'white', tuesday: 'white', wednesday: 'white' },
              ...{ thursday: 'white', friday: 'white' },
            },
            notes: [1, 1],
          }),
        ],
      },
    ],
    steps: [],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
