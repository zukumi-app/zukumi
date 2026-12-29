import { areas } from '../blocks/areas.ts';
import { notes } from '../blocks/diagrams.ts';
import { schedule } from '../blocks/schedule.ts';
import { table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

const activities = [1, 2, 3, 4, 5].map((number) => `activity#${String(number)}`);

export const product = {
  customer_journey: {
    group: 'product',
    minutes: { from: 60, to: 120 },
    people: { from: 3, to: 10 },
    frames: [
      {
        name: 'journey',
        blocks: [
          table({
            columns: ['phase', 'notice', 'compare', 'decide', 'use', 'stay'],
            rows: ['does', 'contact', 'feels', 'problem', 'idea'],
            widths: [240, 320, 320, 320, 320, 320],
            rowHeight: 160,
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'journey', minutes: 10 },
      { do: 'talk', in: 'journey', minutes: 30 },
      { do: 'talk', in: 'journey', minutes: 20 },
    ],
  },
  empathy_map: {
    group: 'product',
    minutes: { from: 20, to: 45 },
    people: { from: 2, to: 8 },
    frames: [
      {
        name: 'view',
        blocks: [
          areas({
            grid: [
              'thinks thinks person person says says',
              'feels feels person person does does',
              'worries worries worries wishes wishes wishes',
            ],
            fills: {
              ...{ thinks: 'sky', feels: 'lilac', person: 'white', says: 'mint', does: 'sand' },
              ...{ worries: 'salmon', wishes: 'mist' },
            },
            notes: [1, 2],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'view', minutes: 5 },
      { do: 'write', in: 'view', minutes: 10 },
      { do: 'talk', in: 'view', minutes: 15 },
      { do: 'vote', in: 'view', minutes: 3 },
    ],
  },
  persona: {
    group: 'product',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 8 },
    frames: [
      {
        name: 'profile',
        blocks: [
          areas({
            grid: ['portrait everyday goals', 'portrait quote hurdles'],
            fills: {
              ...{ portrait: 'white', everyday: 'sand', goals: 'mint' },
              ...{ quote: 'lilac', hurdles: 'salmon' },
            },
            notes: [3, 2],
          }),
        ],
      },
      {
        name: 'evidence',
        blocks: [
          areas({
            grid: ['known', 'assumed'],
            fills: { known: 'mint', assumed: 'mist' },
            notes: [3, 2],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'profile', minutes: 5 },
      { do: 'write', in: 'profile', minutes: 10 },
      { do: 'talk', in: 'profile', minutes: 20 },
      { do: 'talk', in: 'evidence', minutes: 10 },
    ],
  },
  story_map: {
    group: 'product',
    minutes: { from: 60, to: 120 },
    people: { from: 3, to: 10 },
    frames: [
      {
        name: 'story',
        blocks: [
          schedule({
            columns: activities,
            lanes: ['first', 'next', 'later'],
            bars: [0, 1, 2].flatMap((lane) =>
              activities.map((_, from) => {
                const fill = lane === 0 ? 'mint' : 'sand';
                return { text: 'feature', lane, from, to: from + 1, fill } as const;
              }),
            ),
            columnWidth: 340,
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'story', minutes: 15 },
      { do: 'write', in: 'story', minutes: 10 },
      { do: 'talk', in: 'story', minutes: 25 },
      { do: 'talk', in: 'story', minutes: 15 },
    ],
  },
  problem_statement: {
    group: 'product',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 8 },
    frames: [
      {
        name: 'understand',
        blocks: [
          areas({
            grid: ['whom when', 'effects solved'],
            fills: { whom: 'sky', when: 'sand', effects: 'salmon', solved: 'mint' },
            notes: [3, 2],
          }),
        ],
      },
      {
        name: 'phrase',
        blocks: [
          notes({ color: 'lilac', perRow: 1, isWide: true, scale: 2.2 }, 'sentence'),
          notes({ color: 'straw', perRow: 3, scale: 1.4 }, 'how', 'how', 'how'),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'understand', minutes: 8 },
      { do: 'talk', in: 'understand', minutes: 15 },
      { do: 'talk', in: 'phrase', minutes: 10 },
      { do: 'talk', in: 'phrase', minutes: 10 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
