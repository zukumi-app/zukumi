import { areas } from '../blocks/areas.ts';
import { chain, diagram } from '../blocks/diagrams.ts';
import { fishbone } from '../blocks/fishbone.ts';
import { table } from '../blocks/tables.ts';
import type { TemplatePlan } from '../plan.ts';

export const processes = {
  flowchart: {
    group: 'processes',
    minutes: { from: 15, to: 45 },
    people: { from: 1, to: 6 },
    frames: [
      {
        name: 'flow',
        blocks: [
          diagram({
            boxes: [
              ['begin', 0, 0, 'end'],
              ['step#1', 1, 0],
              ['step#2', 2, 0],
              ['question', 3, 0, 'question'],
              ['step#3', 4, 0],
              ['finish', 5, 0, 'end'],
              ['step#4', 2, 1.4],
            ],
            links: [
              [0, 1],
              [1, 2],
              [2, 3],
              [3, 4, 'yes'],
              [4, 5],
              [3, 6, 'no', { captionAt: 0.3 }],
              [6, 2],
            ],
          }),
        ],
      },
    ],
    steps: [],
  },
  causes: {
    group: 'processes',
    minutes: { from: 30, to: 60 },
    people: { from: 3, to: 10 },
    frames: [
      {
        name: 'search',
        blocks: [
          fishbone({
            problem: 'problem',
            above: [
              { name: 'people', fill: 'sky' },
              { name: 'process', fill: 'mint' },
              { name: 'technology', fill: 'lilac' },
            ],
            below: [
              { name: 'material', fill: 'sand' },
              { name: 'surroundings', fill: 'mist' },
              { name: 'measurement', fill: 'white' },
            ],
          }),
        ],
      },
      {
        name: 'act',
        blocks: [
          table({
            columns: ['cause', 'action', 'who', 'until'],
            emptyRows: 5,
            widths: [420, 420, 240, 200],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'search', minutes: 5 },
      { do: 'write', in: 'search', minutes: 8 },
      { do: 'talk', in: 'search', minutes: 15 },
      { do: 'vote', in: 'search', minutes: 3 },
      { do: 'talk', in: 'act', minutes: 10 },
    ],
  },
  five_whys: {
    group: 'processes',
    minutes: { from: 15, to: 30 },
    people: { from: 2, to: 8 },
    frames: [
      {
        name: 'why',
        blocks: [
          chain('sky', 'problem', 'ask#1', 'ask#2', 'ask#3', 'ask#4', 'ask#5'),
          areas({
            grid: ['happened answer#1 answer#2 answer#3 answer#4 answer#5'],
            fills: {
              ...{ happened: 'salmon', 'answer#1': 'white', 'answer#2': 'white' },
              ...{ 'answer#3': 'white', 'answer#4': 'white', 'answer#5': 'mint' },
            },
            notes: [1, 2],
          }),
          table({
            columns: ['cause', 'action', 'who', 'until'],
            emptyRows: 1,
            widths: [540, 540, 240, 200],
          }),
        ],
      },
    ],
    steps: [
      { do: 'talk', in: 'why', minutes: 3 },
      { do: 'talk', in: 'why', minutes: 12 },
      { do: 'talk', in: 'why', minutes: 5 },
    ],
  },
  swimlanes: {
    group: 'processes',
    minutes: { from: 30, to: 60 },
    people: { from: 2, to: 8 },
    frames: [
      {
        name: 'flow',
        blocks: [
          diagram({
            boxes: [
              ['ask_for', 0, 0, 'end'],
              ['record', 1, 1],
              ['complete', 2, 1, 'question'],
              ['add', 2, 0],
              ['carry_out', 3, 2],
              ['check', 4, 2],
              ['bill', 5, 3],
              ['pay', 6, 0],
              ['close', 7, 3, 'end'],
            ],
            links: [
              [0, 1, null, { from: 'bottom', to: 'left' }],
              [1, 2],
              [2, 3, 'no', { captionAt: 0.65 }],
              [3, 1, null, { from: 'left', to: 'top' }],
              [2, 4, 'yes', { captionAt: 0.25 }],
              [4, 5],
              [5, 6],
              [6, 7, null, { from: 'top', to: 'left' }],
              [7, 8, null, { from: 'right', to: 'top' }],
            ],
            lanes: ['customer', 'sales', 'team', 'accounts'],
          }),
        ],
      },
    ],
    steps: [],
  },
  organization_chart: {
    group: 'processes',
    minutes: { from: 15, to: 30 },
    people: { from: 1, to: 4 },
    frames: [
      {
        name: 'chart',
        blocks: [
          diagram({
            boxes: [
              ['lead', 2.5, 0, 'main'],
              ['unit#1', 0.5, 1.2],
              ['unit#2', 2.5, 1.2],
              ['unit#3', 4.5, 1.2],
              ['member', 0, 2.4],
              ['member', 1, 2.4],
              ['member', 2, 2.4],
              ['member', 3, 2.4],
              ['member', 4, 2.4],
              ['member', 5, 2.4],
            ],
            links: [
              [0, 1],
              [0, 2],
              [0, 3],
              [1, 4],
              [1, 5],
              [2, 6],
              [2, 7],
              [3, 8],
              [3, 9],
            ],
            lines: 'plain',
          }),
        ],
      },
    ],
    steps: [],
  },
} as const satisfies Readonly<Record<string, TemplatePlan>>;
