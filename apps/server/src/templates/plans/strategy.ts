import { areas, space } from '../blocks/areas.ts';
import { beside, type Block } from '../blocks/block.ts';
import { schedule } from '../blocks/schedule.ts';
import { table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

/** A goal and the numbers that show whether it is reached. */
function goal(name: string): Block {
  return table({
    columns: [name, 'start', 'target', 'current'],
    rows: ['result#1', 'result#2', 'result#3'],
    widths: [460, 130, 130, 130],
    rowHeight: 120,
  });
}

export const strategy = {
  swot: {
    group: 'strategy',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 12 },
    frames: [
      {
        name: 'analysis',
        blocks: [
          areas({
            grid: ['strengths weaknesses', 'chances risks'],
            fills: { strengths: 'mint', weaknesses: 'salmon', chances: 'sky', risks: 'sand' },
            notes: [4, 2],
          }),
        ],
      },
      {
        name: 'result',
        blocks: [
          areas({
            grid: ['use', 'protect'],
            fills: { use: 'white', protect: 'white' },
            notes: [3, 2],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'analysis', minutes: 10 },
      { do: 'talk', in: 'analysis', minutes: 15 },
      { do: 'vote', in: 'analysis', minutes: 4 },
      { do: 'talk', in: 'result', minutes: 15 },
    ],
  },
  roadmap: {
    group: 'strategy',
    minutes: { from: 30, to: 90 },
    people: { from: 2, to: 10 },
    frames: [
      {
        name: 'order',
        blocks: [
          schedule({
            columns: ['now', 'soon', 'later'],
            lanes: ['theme#1', 'theme#2', 'theme#3'],
            bars: [
              { text: 'plan', lane: 0, from: 0, to: 1, fill: 'mint' },
              { text: 'plan', lane: 0, from: 1, to: 2, fill: 'mint' },
              { text: 'plan', lane: 1, from: 0, to: 1, fill: 'sky' },
              { text: 'plan', lane: 1, from: 2, to: 3, fill: 'sky' },
              { text: 'plan', lane: 2, from: 1, to: 2, fill: 'lilac' },
              { text: 'plan', lane: 2, from: 2, to: 3, fill: 'lilac' },
            ],
            columnWidth: 440,
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'order', minutes: 10 },
      { do: 'talk', in: 'order', minutes: 20 },
      { do: 'vote', in: 'order', minutes: 4 },
    ],
  },
  stakeholders: {
    group: 'strategy',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 8 },
    frames: [
      {
        name: 'map',
        blocks: [
          beside(
            space(2, 4, 'straw'),
            areas({
              grid: ['satisfy involve', 'watch inform'],
              fills: { satisfy: 'sky', involve: 'mint', watch: 'mist', inform: 'sand' },
              notes: [3, 2],
              axes: { x: 'interest', y: 'influence' },
            }),
          ),
        ],
      },
      {
        name: 'contact',
        blocks: [
          table({
            columns: ['whom', 'needs', 'offer', 'who'],
            emptyRows: 6,
            widths: [300, 420, 420, 240],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'map', minutes: 6 },
      { do: 'talk', in: 'map', minutes: 15 },
      { do: 'talk', in: 'contact', minutes: 15 },
    ],
  },
  quarter_goals: {
    group: 'strategy',
    minutes: { from: 60, to: 120 },
    people: { from: 3, to: 12 },
    frames: [
      {
        name: 'goals',
        blocks: [
          beside(goal('goal#1'), goal('goal#2'), goal('goal#3')),
          areas({ grid: ['not_now'], fills: { not_now: 'mist' }, notes: [6, 1] }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'goals', minutes: 20 },
      { do: 'talk', in: 'goals', minutes: 30 },
      { do: 'write', in: 'goals', minutes: 5 },
      { do: 'talk', in: 'goals', minutes: 15 },
    ],
  },
  business_model: {
    group: 'strategy',
    minutes: { from: 45, to: 90 },
    people: { from: 1, to: 6 },
    frames: [
      {
        name: 'model',
        blocks: [
          areas({
            grid: ['whom problem offer', 'reach income costs'],
            fills: {
              ...{ whom: 'sky', problem: 'salmon', offer: 'mint' },
              ...{ reach: 'lilac', income: 'sand', costs: 'mist' },
            },
            notes: [3, 2],
          }),
        ],
      },
      {
        name: 'doubt',
        blocks: [
          areas({
            grid: ['unsure', 'test'],
            fills: { unsure: 'salmon', test: 'white' },
            notes: [3, 2],
          }),
        ],
      },
    ],
    steps: [
      { do: 'write', in: 'model', minutes: 10 },
      { do: 'talk', in: 'model', minutes: 30 },
      { do: 'vote', in: 'model', minutes: 4 },
      { do: 'talk', in: 'doubt', minutes: 15 },
    ],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
